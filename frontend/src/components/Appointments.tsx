import { useCallback, useState, type FormEvent } from "react";
import { appointmentLabels, getAppointments, saveAppointment, type Appointment, type AppointmentStatus } from "../api/appointments";
import { getErrorMessage } from "../api/client";
import { getPatients, type Patient } from "../api/patients";
import { dateAt, localInput, mondayOf } from "../calendarDates";
import { useRequest } from "../useRequest";

interface Draft {
  id?: number;
  patient: string;
  starts: string;
  ends: string;
  status: AppointmentStatus;
  note: string;
}

const dayFormat = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short" });
const weekFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" });
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });

function CalendarWeek({ start, patients, initialPatient, shiftWeek }: {
  start: Date;
  patients: Patient[];
  initialPatient: string;
  shiftWeek: (delta: number) => void;
}) {
  const weekStart = start.toISOString();
  const weekEnd = dateAt(start, 7).toISOString();
  const load = useCallback((signal: AbortSignal) => getAppointments(weekStart, weekEnd, signal), [weekStart, weekEnd]);
  const { result, reload } = useRequest(load);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const days = Array.from({ length: 7 }, (_, index) => dateAt(start, index));

  const openNew = (day: Date) => {
    const begins = dateAt(day, 0, 9);
    setError("");
    setNotice("");
    setDraft({
      patient: initialPatient || String(patients[0]?.id ?? ""),
      starts: localInput(begins),
      ends: localInput(new Date(begins.getTime() + 30 * 60_000)),
      status: "scheduled",
      note: "",
    });
  };

  const openEdit = (entry: Appointment, day?: Date) => {
    const original = new Date(entry.starts_at);
    const startTime = day ? new Date(day) : original;
    if (day) startTime.setHours(original.getHours(), original.getMinutes());
    const endTime = new Date(startTime.getTime() + Date.parse(entry.ends_at) - original.getTime());
    setError("");
    setNotice("");
    setDraft({
      id: entry.id, patient: String(entry.patient_id),
      starts: localInput(startTime), ends: localInput(endTime),
      status: entry.status, note: entry.note ?? "",
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || busy) return;
    const begins = new Date(draft.starts);
    const ends = new Date(draft.ends);
    if (!Number.isFinite(begins.getTime()) || !Number.isFinite(ends.getTime()) ||
      begins >= ends || localInput(begins) !== draft.starts || localInput(ends) !== draft.ends) {
      setError("Укажите допустимое время. Окончание должно быть позже начала.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveAppointment({
        patient_id: Number(draft.patient), starts_at: begins.toISOString(), ends_at: ends.toISOString(),
        status: draft.status, note: draft.note.trim() || null,
      }, draft.id);
      setDraft(null);
      setNotice("Приём сохранён.");
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось сохранить приём."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="workspace-panel calendar" aria-label="Недельный календарь">
      <div className="section-actions calendar-navigation">
        <h2>{weekFormat.formatRange(start, days[6])}</h2>
        <button type="button" className="workspace-button" disabled={Boolean(draft)} onClick={() => shiftWeek(-1)}>Предыдущая неделя</button>
        <button type="button" className="workspace-button" disabled={Boolean(draft)} onClick={() => shiftWeek(1)}>Следующая неделя</button>
      </div>
      {patients.length === 0 && <p>Чтобы записать на приём, <a href="#/patients">добавьте пациента</a>.</p>}

      {draft && (
        <form className="workspace-form appointment-form" aria-label={draft.id === undefined ? "Новый приём" : "Редактирование приёма"} onSubmit={submit}>
          <div className="workspace-fields">
            <label>
              Пациент
              <select value={draft.patient} onChange={(event) => setDraft({ ...draft, patient: event.target.value })} required disabled={busy}>
                <option value="">Выберите пациента</option>
                {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.full_name} · ID {patient.id}</option>)}
              </select>
            </label>
            <label>
              Статус
              <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as AppointmentStatus })} disabled={busy}>
                {Object.entries(appointmentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="workspace-fields">
            <label>
              Начало
              <input type="datetime-local" value={draft.starts} onChange={(event) => setDraft({ ...draft, starts: event.target.value })} required disabled={busy} />
            </label>
            <label>
              Окончание
              <input type="datetime-local" value={draft.ends} onChange={(event) => setDraft({ ...draft, ends: event.target.value })} required disabled={busy} />
            </label>
          </div>
          <label>
            Примечание
            <input value={draft.note} maxLength={400} onChange={(event) => setDraft({ ...draft, note: event.target.value })} disabled={busy} />
          </label>
          {error && <p className="workspace-error" role="alert">{error}</p>}
          <div className="section-actions">
            <button type="submit" className="workspace-button primary-action" disabled={busy}>Сохранить приём</button>
            <button type="button" className="workspace-button" onClick={() => setDraft(null)} disabled={busy}>Отмена</button>
          </div>
        </form>
      )}

      {notice && <p className="workspace-notice" role="status">{notice}</p>}
      {result.status === "loading" && <p role="status">Загрузка приёмов…</p>}
      {result.status === "error" && (
        <div className="section-actions">
          <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить приёмы.")}</p>
          <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
        </div>
      )}
      {result.status === "success" && (
        <div className="calendar-days">
          {days.map((day) => {
            const nextDay = dateAt(day, 1);
            const entries = result.data.filter((entry) => new Date(entry.starts_at) < nextDay && new Date(entry.ends_at) > day);
            return (
              <section key={day.toISOString()} className="calendar-day" aria-label={dayFormat.format(day)}
                onDragOver={event => {
                  if (!draft && event.dataTransfer.types.includes("application/x-medcore-visit")) event.preventDefault();
                }}
                onDrop={event => {
                  event.preventDefault();
                  const id = Number(event.dataTransfer.getData("application/x-medcore-visit"));
                  const visit = result.data.find(item => item.id === id && item.status === "scheduled");
                  if (visit && !draft) {
                    openEdit(visit, day);
                    requestAnimationFrame(() => document.querySelector(".appointment-form")?.scrollIntoView({ block: "nearest" }));
                  }
                }}>
                <h3>{dayFormat.format(day)}</h3>
                {entries.map((entry) => (
                  <article className="calendar-entry" key={entry.id}
                    draggable={!draft && entry.status === "scheduled"}
                    onDragStart={event => event.dataTransfer.setData("application/x-medcore-visit", String(entry.id))}>
                    <a href={`#/patients/${entry.patient_id}`}>{patients.find(({ id }) => id === entry.patient_id)?.full_name ?? `Пациент №${entry.patient_id}`}</a>
                    <p>{dateFormat.formatRange(new Date(entry.starts_at), new Date(entry.ends_at))}</p>
                    <p>{appointmentLabels[entry.status]}</p>
                    {entry.note && <p>{entry.note}</p>}
                    <button type="button" className="workspace-button" disabled={Boolean(draft)} onClick={() => openEdit(entry)}>Изменить приём</button>
                  </article>
                ))}
                <button type="button" className="workspace-button calendar-add" disabled={Boolean(draft) || patients.length === 0}
                  onClick={() => openNew(day)}>Записать на приём</button>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function Appointments({ initialPatientId }: { initialPatientId: string }) {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const { result, reload } = useRequest(getPatients);
  if (result.status === "loading") return <p role="status">Загрузка пациентов…</p>;
  if (result.status === "error") return (
    <div className="workspace-panel section-actions">
      <p role="alert">Не удалось загрузить пациентов для календаря.</p>
      <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
    </div>
  );
  const initialPatient = result.data.some(({ id }) => String(id) === initialPatientId) ? initialPatientId : "";
  return <CalendarWeek key={week.toISOString()} start={week} patients={result.data} initialPatient={initialPatient}
    shiftWeek={(delta) => setWeek((current) => dateAt(current, delta * 7))} />;
}
