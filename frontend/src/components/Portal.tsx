import { useCallback, useState, type FormEvent } from "react";
import { useScheduleUpdates } from "../useScheduleUpdates";
import Documents from "./Documents";
import { money, type Invoice } from "../api/billing";
import api, { getErrorMessage } from "../api/client";
import { visitLabel } from "../api/clinics";
import type { AppointmentStatus } from "../api/appointments";
import type { Doctor } from "../api/clinics";
import { useRequest } from "../useRequest";

type Card = { id: number; full_name: string; clinic: string; address: string | null };
type Visit = Invoice & {
  id: number;
  starts_at: string;
  ends_at: string;
  doctor: string;
  arrived_at: string | null;
  started_at: string | null;
  status: AppointmentStatus;
  patient_report: string | null;
};

const halfHour = 30 * 60_000;
const date = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" });

async function listCards(signal: AbortSignal) {
  return (await api.get<Card[]>("/portal/cards", { signal })).data;
}

function Slots({ path, doctor, moving, done }: {
  path: string;
  doctor: number;
  moving: Visit | null;
  done: (message: string) => void;
}) {
  const load = useCallback(async (signal: AbortSignal) => {
    return (await api.get<string[]>(path + "/slots", { params: { doctor_id: doctor }, signal })).data;
  }, [path, doctor]);
  const { result, reload } = useRequest(load);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = { doctor_id: doctor, starts_at: new FormData(event.currentTarget).get("slot") };
    setBusy(true);
    setError("");
    try {
      if (moving) await api.put(path + "/visits/" + moving.id, data);
      else await api.post(path + "/visits", data);
      done(moving ? "Приём перенесён." : "Вы записаны на приём.");
    } catch (reason) {
      setError(getErrorMessage(reason, "Проверьте расписание перед повторной записью."));
      reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="workspace-form" onSubmit={save}>
      {result.status === "loading" && <p role="status">Ищем свободное время…</p>}
      {result.status === "error" && <button className="workspace-button" type="button" onClick={reload}>Загрузить время повторно</button>}
      {result.status === "success" && (result.data.length ? (
        <>
          <label>Свободное время (МСК)
            <select name="slot" required defaultValue="" disabled={busy}>
              <option value="">Выберите дату и время</option>
              {result.data.map(slot => <option key={slot} value={slot}>{date.format(new Date(slot))}</option>)}
            </select>
          </label>
          <button className="workspace-button primary-action" disabled={busy}>{moving ? "Подтвердить перенос" : "Записаться"}</button>
        </>
      ) : <p>На ближайшие две недели свободных мест нет.</p>)}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function PatientSchedule({ card }: { card: Card }) {
  const path = "/portal/cards/" + card.id;
  const load = useCallback(async (signal: AbortSignal) => {
    return (await api.get<{ visits: Visit[]; doctors: Doctor[] }>(path, { signal })).data;
  }, [path]);
  const { result, reload, refresh: sync } = useRequest(load);
  const connected = useScheduleUpdates("cards/" + card.id, sync);
  const [doctor, setDoctor] = useState(0);
  const [moving, setMoving] = useState<Visit | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function refresh(message: string) {
    setNotice(message);
    setMoving(null);
    setError("");
    setDoctor(0);
    reload();
  }

  async function cancel(visit: Visit) {
    if (busy || !window.confirm("Отменить приём " + date.format(new Date(visit.starts_at)) + " МСК?")) return;
    setNotice("");
    setBusy(true);
    try {
      await api.delete(path + "/visits/" + visit.id);
      refresh("Запись отменена.");
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось отменить запись."));
    } finally {
      setBusy(false);
    }
  }

  if (result.status === "loading") return <p role="status">Загрузка визитов…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить визиты повторно</button>;
  const { doctors, visits } = result.data;
  const selected = doctor || doctors[0]?.id;
  return (
    <>
      {visits.filter(v => v.status === "scheduled" && v.arrived_at).map(v => (
        <section className="workspace-panel queue-banner" key={v.id} role="status">
          <h2>{v.started_at ? "Приём начался" : "Вы в очереди"}</h2>
          <p>{v.doctor} · {date.format(new Date(v.starts_at))} МСК</p>
        </section>
      ))}
      <section className="workspace-panel workspace-form" id="reservation">
        <h2>{moving ? "Перенос приёма · " + date.format(new Date(moving.starts_at)) + " МСК" : "Запись к врачу"}</h2>
        {moving && <button className="workspace-button" onClick={() => setMoving(null)}>Отменить перенос</button>}
        {selected ? (
          <>
            <label>Врач
              <select value={selected} onChange={event => setDoctor(Number(event.target.value))}>
                {doctors.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
            </label>
            <Slots key={selected + "-" + moving?.id} doctor={selected} path={path} moving={moving} done={refresh} />
          </>
        ) : <p>В клинике пока нет врачей для записи.</p>}
        {notice && <p className="workspace-notice" role="status">{notice}</p>}
      </section>
      <section className="workspace-panel">
        <div className="section-actions">
          <h2>Мои визиты</h2>
          <small>{connected ? "Обновляются автоматически" : "Нет связи с расписанием"}</small>
          <button className="workspace-button" disabled={busy} onClick={() => refresh("")}>Обновить</button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!visits.length && <p>Здесь появятся записи к врачу.</p>}
        <ul className="history-list">
          {visits.map(visit => (
            <li className="clinic-visit" key={visit.id}>
              <h3>{visit.doctor} · {visitLabel(visit)}</h3>
              <p>{date.formatRange(new Date(visit.starts_at), new Date(visit.ends_at))} МСК</p>
              {visit.invoice_id && visit.amount !== null && (
                <p className="portal-invoice">Счёт №{visit.invoice_id} · {visit.service_name} · {money(visit.amount)} · {visit.paid_at ? "Оплачен" : "Ожидает оплаты"}</p>
              )}
              {visit.patient_report && (
                <div className="patient-report">
                  <h3>Заключение для пациента</h3>
                  <p>{card.clinic} · {card.full_name}</p>
                  <p>{visit.patient_report}</p>
                  <button className="workspace-button entry-actions" onClick={event => {
                    const report = event.currentTarget.closest("li");
                    report?.classList.add("printing");
                    window.print();
                    report?.classList.remove("printing");
                  }}>Печать / PDF</button>
                </div>
              )}
              {visit.status === "scheduled" && !visit.arrived_at && new Date(visit.starts_at) > new Date() && (
                <div className="section-actions">
                  {Date.parse(visit.ends_at) - Date.parse(visit.starts_at) === halfHour &&
                    <button className="workspace-button" disabled={busy} onClick={() => {
                      setMoving(visit);
                      setNotice("");
                      document.getElementById("reservation")?.scrollIntoView();
                    }}>Перенести</button>}
                  <button className="workspace-button destructive-action" disabled={busy} onClick={() => cancel(visit)}>Отменить запись</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function Portal() {
  const { result, reload } = useRequest(listCards);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/portal/join", { token: new FormData(event.currentTarget).get("token") });
      setSelected(0);
      reload();
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось подключить карту."));
    } finally {
      setBusy(false);
    }
  }
  if (result.status === "loading") return <p role="status">Загрузка карт…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить карты повторно</button>;
  const cards = result.data;
  const card = cards.find(item => item.id === selected) ?? cards[0];
  return (
    <>
      <section className="workspace-panel workspace-form">
        {card && <label>Карта пациента
          <select value={card.id} onChange={event => setSelected(Number(event.target.value))}>
            {cards.map(item => <option key={item.id} value={item.id}>{item.clinic} · {item.full_name}</option>)}
          </select>
        </label>}
        {card?.address && <p>{card.address}</p>}
        <details open={!card} className="clinic-disclosure">
          <summary>Подключить карту клиники</summary>
          <form onSubmit={join} className="workspace-form entry-actions">
            <p>Получите код в регистратуре для email этого аккаунта. Код действует сутки.</p>
            <label>Код пациента<input required name="token" autoComplete="off" disabled={busy} /></label>
            <button className="workspace-button primary-action" disabled={busy}>Подключить карту</button>
            {error && <p role="alert">{error}</p>}
          </form>
        </details>
      </section>
      {card && <Documents key={"docs-" + card.id} patientId={card.id} />}
      {card && <PatientSchedule key={card.id} card={card} />}
    </>
  );
}
