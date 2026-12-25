import { useCallback, useState, type FormEvent } from "react";
import ReportDraft from "./ReportDraft";
import { useScheduleUpdates } from "../useScheduleUpdates";
import {
  changeQueue, getQueue, visitLabel, type QueueAction, completeClinicVisit, getClinicVisits, getClinicWorkload, saveClinicVisit,
  type ClinicInfo, type ClinicVisit, type Doctor, type RegistryPatient,
} from "../api/clinics";
import { getErrorMessage } from "../api/client";
import { dateAt, localInput, mondayOf } from "../calendarDates";
import { useRequest } from "../useRequest";

interface Roster { doctors: Doctor[]; patients: RegistryPatient[] }
interface Booking {
  id?: number;
  patient: string;
  doctor: string;
  start: string;
  end: string;
  status: "scheduled" | "cancelled";
}

const rangeFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" });
const visitFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });

function ScheduleWeek({ clinic, roster, week, changeWeek }: {
  clinic: ClinicInfo;
  roster?: Roster;
  week: Date;
  changeWeek: (days: number) => void;
}) {
  const starts = week.toISOString();
  const ends = dateAt(week, 7).toISOString();
  const load = useCallback(async (signal: AbortSignal) => {
    const [visits, queue, workload] = await Promise.all([
      getClinicVisits(clinic.id, starts, ends, signal),
      getQueue(clinic.id, signal),
      clinic.role === "manager" ? getClinicWorkload(clinic.id, starts, ends, signal) : [],
    ]);
    return { visits, queue, workload };
  }, [clinic.id, clinic.role, starts, ends]);
  const { result, reload, refresh } = useRequest(load);
  const connected = useScheduleUpdates("clinics/" + clinic.id, refresh);
  const [queueOnly, setQueueOnly] = useState(false);
  const [doctorFilter, setDoctorFilter] = useState("");
  const [draft, setDraft] = useState<Booking | null>(null);
  const [completion, setCompletion] = useState<{ visit: ClinicVisit; summary: string; report: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const editing = Boolean(draft || completion || pending);

  async function advance(visit: ClinicVisit, action: QueueAction) {
    if (editing) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await changeQueue(clinic.id, visit.id, action);
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось обновить очередь."));
    } finally {
      refresh();
      setPending(false);
    }
  }

  const beginBooking = (visit?: ClinicVisit) => {
    if (!roster) return;
    const today = new Date();
    const day = today >= week && today < dateAt(week, 7) ? today : week;
    const start = dateAt(day, 0, 9);
    setError("");
    setNotice("");
    setDraft(visit ? {
      id: visit.id, patient: String(visit.patient_id), doctor: String(visit.doctor_id),
      start: localInput(new Date(visit.starts_at)), end: localInput(new Date(visit.ends_at)),
      status: visit.status === "cancelled" ? "cancelled" : "scheduled",
    } : {
      patient: String(roster.patients[0]?.id ?? ""), doctor: doctorFilter || String(roster.doctors[0]?.id ?? ""),
      start: localInput(start), end: localInput(new Date(start.getTime() + 30 * 60_000)), status: "scheduled",
    });
  };

  const clearEditor = () => {
    setDraft(null);
    setCompletion(null);
    setError("");
  };

  const saveBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || pending) return;
    const start = new Date(draft.start);
    const end = new Date(draft.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start ||
      localInput(start) !== draft.start || localInput(end) !== draft.end) {
      setError("Укажите допустимое время. Окончание должно быть позже начала.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await saveClinicVisit(clinic.id, {
        patient_id: Number(draft.patient), doctor_id: Number(draft.doctor),
        starts_at: start.toISOString(), ends_at: end.toISOString(),
      }, draft.id === undefined ? undefined : { id: draft.id, status: draft.status });
      setNotice("Приём сохранён.");
      clearEditor();
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось сохранить приём."));
    } finally {
      setPending(false);
    }
  };

  const complete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!completion || pending) return;
    const summary = completion.summary.trim();
    if (!summary) {
      setError("Укажите итог визита.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await completeClinicVisit(clinic.id, completion.visit.id, summary, completion.report);
      setNotice("Приём завершён.");
      clearEditor();
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось завершить приём."));
    } finally {
      setPending(false);
    }
  };

  const ready = result.status === "success";
  const visible = (visit: ClinicVisit) => !doctorFilter || String(visit.doctor_id) === doctorFilter;
  const queue = ready ? result.data.queue.filter(visible) : [];
  const active = queue.filter(v => v.started_at);
  const waiting = queue.filter(v => !v.started_at);
  const weekVisits = ready ? result.data.visits.filter(visible) : [];
  const visits = queueOnly ? [...active, ...waiting] : weekVisits;

  return (
    <section className="workspace-panel clinic-schedule" aria-label="Расписание клиники">
      <h2>{clinic.role === "doctor" ? "Мои приёмы" : "Расписание клиники"}</h2>
      <div className="queue-banner entry-actions">
        <div className="section-actions">
          <h3>{clinic.role === "doctor" ? "Моя очередь" : "Электронная очередь"}</h3>
          <small>{connected ? "Обновляется автоматически" : "Нет связи · обновите вручную"}</small>
        </div>
        <div className="section-actions">
          <strong>Ожидают · {waiting.length}</strong>
          <strong>На приёме · {active.length}</strong>
          {clinic.role === "manager" && <strong>Завершено за неделю · {weekVisits.filter(v => v.status === "completed").length}</strong>}
        </div>
        {waiting.length > 0 && <p>Первым пришёл · {waiting[0].patient_name}</p>}
        <div className="section-actions">
          <button className="workspace-button" type="button" disabled={editing} aria-pressed={queueOnly}
            onClick={() => setQueueOnly(!queueOnly)}>{queueOnly ? "К расписанию недели" : "Открыть очередь"}</button>
          {queueOnly && <span>Сначала текущие приёмы, затем пациенты по времени прихода</span>}
        </div>
      </div>
      {!queueOnly && <p className="entry-actions">{rangeFormat.formatRange(week, dateAt(week, 6))}</p>}
      <div className="section-actions entry-actions">
        <button type="button" className="workspace-button" disabled={editing || queueOnly} onClick={() => changeWeek(-7)}>Предыдущая неделя</button>
        <button type="button" className="workspace-button" disabled={editing || queueOnly} onClick={() => changeWeek(7)}>Следующая неделя</button>
        <button type="button" className="workspace-button" disabled={!ready || editing} onClick={reload}>Обновить расписание</button>
        {roster && !queueOnly && (
          <button type="button" className="workspace-button primary-action" disabled={!ready || editing || !roster.doctors.length || !roster.patients.length}
            onClick={() => beginBooking()}>Записать в клинику</button>
        )}
      </div>
      {roster && !roster.doctors.length && <p className="entry-actions">Сначала врач должен принять приглашение в клинику.</p>}
      {roster && !roster.patients.length && <p className="entry-actions">Добавьте пациента в регистратуре.</p>}
      {roster && roster.doctors.length > 0 && (
        <div className="section-actions timeline-filter entry-actions">
          <label htmlFor="clinic-doctor-filter">Расписание врача</label>
          <select id="clinic-doctor-filter" value={doctorFilter} disabled={editing} onChange={(event) => setDoctorFilter(event.target.value)}>
            <option value="">Все врачи</option>
            {roster.doctors.map((doctor) => <option value={doctor.id} key={doctor.id}>{doctor.name}</option>)}
          </select>
        </div>
      )}

      {draft && roster && (
        <form className="workspace-form appointment-form entry-actions" aria-label="Запись в клинику" onSubmit={saveBooking}>
          <div className="workspace-fields">
            <label>
              Пациент
              <select value={draft.patient} onChange={(event) => setDraft({ ...draft, patient: event.target.value })} required disabled={pending}>
                <option value="">Выберите пациента</option>
                {roster.patients.map((patient) => <option value={patient.id} key={patient.id}>{patient.full_name} · ID {patient.id}</option>)}
              </select>
            </label>
            <label>
              Врач
              <select value={draft.doctor} onChange={(event) => setDraft({ ...draft, doctor: event.target.value })} required disabled={pending}>
                <option value="">Выберите врача</option>
                {roster.doctors.map((doctor) => <option value={doctor.id} key={doctor.id}>{doctor.name}</option>)}
              </select>
            </label>
          </div>
          <div className="workspace-fields">
            <label>Начало<input type="datetime-local" value={draft.start} required disabled={pending}
              onChange={(event) => setDraft({ ...draft, start: event.target.value })} /></label>
            <label>Окончание<input type="datetime-local" value={draft.end} required disabled={pending}
              onChange={(event) => setDraft({ ...draft, end: event.target.value })} /></label>
          </div>
          {draft.id !== undefined && (
            <label>Статус
              <select value={draft.status} disabled={pending} onChange={(event) => setDraft({
                ...draft, status: event.target.value === "cancelled" ? "cancelled" : "scheduled",
              })}>
                <option value="scheduled">Запланирован</option>
                <option value="cancelled">Отменён</option>
              </select>
            </label>
          )}
          <div className="section-actions">
            <button type="submit" className="workspace-button primary-action" disabled={pending}>Сохранить запись</button>
            <button type="button" className="workspace-button" disabled={pending} onClick={clearEditor}>Отмена</button>
          </div>
        </form>
      )}

      {completion && (
        <form className="workspace-form appointment-form entry-actions" aria-label="Завершение приёма" onSubmit={complete}>
          <label>Итог визита (только для врача)<textarea rows={3} value={completion.summary} required maxLength={1000} disabled={pending}
            onChange={(event) => setCompletion({ ...completion, summary: event.target.value })} /></label>
          <label>Заключение для пациента<textarea rows={4} value={completion.report} maxLength={2000} disabled={pending}
            onChange={(event) => setCompletion({ ...completion, report: event.target.value })} /></label>
          <ReportDraft key={completion.report} clinicId={clinic.id} visitId={completion.visit.id}
            text={completion.report} disabled={pending} apply={report => setCompletion({ ...completion, report })} />
          <div className="section-actions">
            <button type="submit" className="workspace-button primary-action" disabled={pending}>Завершить визит</button>
            <button type="button" className="workspace-button" disabled={pending} onClick={clearEditor}>Отмена</button>
          </div>
        </form>
      )}

      {error && <p className="workspace-error entry-actions" role="alert">{error}</p>}
      {notice && <p className="workspace-notice entry-actions" role="status">{notice}</p>}
      {result.status === "loading" && <p role="status" className="entry-actions">Загрузка расписания…</p>}
      {result.status === "error" && (
        <div className="section-actions entry-actions">
          <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить расписание.")}</p>
          <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
        </div>
      )}
      {ready && (
        <>
          {visits.length === 0 ? <p className="entry-actions">{queueOnly ? "В очереди никого нет." : "На этой неделе нет приёмов."}</p> : (
            <ul className="history-list entry-actions">
              {visits.map((visit) => (
                <li className="clinic-visit" key={visit.id}>
                  <h3>{clinic.role === "doctor" && visit.status === "cancelled" ? visit.patient_name : (
                    <a href={`#/clinic/${clinic.id}/patients/${visit.patient_id}`}>{visit.patient_name}</a>
                  )}</h3>
                  <p>{visitFormat.formatRange(new Date(visit.starts_at), new Date(visit.ends_at))} · <span>{visitLabel(visit)}</span></p>
                  {clinic.role !== "doctor" && <p>Врач: {visit.doctor_name}</p>}
                  {visit.summary && <p className="analysis-text">{visit.summary}</p>}
                  {visit.patient_report && <p className="analysis-text">Для пациента · {visit.patient_report}</p>}
                  {visit.status === "scheduled" && visit.arrived_at && (
                    <p className="queue-time">Приход · {visitFormat.format(new Date(visit.arrived_at))}
                      {visit.started_at && " · Начало · " + visitFormat.format(new Date(visit.started_at))}</p>
                  )}
                  {roster && visit.status === "scheduled" && !visit.started_at && (
                    <button className="workspace-button" type="button" disabled={editing}
                      onClick={() => advance(visit, visit.arrived_at ? "withdraw" : "arrive")}>
                      {visit.arrived_at ? "Снять с очереди" : "Пациент пришёл"}
                    </button>
                  )}
                  {roster && visit.status !== "completed" && !visit.arrived_at && (
                    <button className="workspace-button" type="button" disabled={editing} onClick={() => beginBooking(visit)}>Изменить запись</button>
                  )}
                  {clinic.role === "doctor" && visit.status === "scheduled" && visit.arrived_at && !visit.started_at && (
                    <button className="workspace-button primary-action" type="button" disabled={editing || active.length > 0}
                      onClick={() => advance(visit, "start")}>Начать приём</button>
                  )}
                  {clinic.role === "doctor" && visit.status === "scheduled" && (!visit.arrived_at || visit.started_at) && (
                    <button className="workspace-button" type="button" disabled={editing} onClick={() => {
                      setError("");
                      setNotice("");
                      setCompletion({ visit, summary: "", report: "" });
                    }}>{visit.started_at ? "Завершить приём" : "Внести итог без очереди"}</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {clinic.role === "manager" && (
            <section aria-label="Загрузка врачей" className="clinic-workload entry-actions">
              <h3>Загрузка врачей за неделю</h3>
              {result.data.workload.length === 0 ? <p>В клинике пока нет врачей.</p> : (
                <ul className="history-list">
                  {result.data.workload.map((doctor) => (
                    <li key={doctor.id} className="clinic-visit">
                      <strong>{doctor.name}</strong>
                      <p>Запланировано: {doctor.scheduled} · Завершено: {doctor.completed} · Отменено: {doctor.cancelled}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

export default function ClinicSchedule({ clinic, roster }: { clinic: ClinicInfo; roster?: Roster }) {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  return <ScheduleWeek key={week.toISOString()} clinic={clinic} roster={roster} week={week}
    changeWeek={(days) => setWeek((current) => dateAt(current, days))} />;
}
