import { useCallback, useState } from "react";
import { appointmentLabels } from "../api/appointments";
import { getErrorMessage } from "../api/client";
import { getPatient } from "../api/patients";
import { getTimeline, type EventKind } from "../api/timeline";
import { useRequest } from "../useRequest";
import ConsultationAnalysis from "./ConsultationAnalysis";

const labels: Record<EventKind, string> = {
  record: "Медзапись",
  consultation: "ИИ-консультация",
  appointment: "Приём",
};
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
const pageSize = 20;

function EventList({ patientId, kind }: { patientId: number; kind: EventKind | "" }) {
  const [offset, setOffset] = useState(0);
  return <EventPage key={offset} patientId={patientId} kind={kind} offset={offset} onChange={setOffset} />;
}

function EventPage({ patientId, kind, offset, onChange }: {
  patientId: number;
  kind: EventKind | "";
  offset: number;
  onChange: (offset: number) => void;
}) {
  const load = useCallback((signal: AbortSignal) => getTimeline(patientId, kind, offset, pageSize, signal), [patientId, kind, offset]);
  const { result, reload } = useRequest(load);

  if (result.status === "loading") return <p role="status">Загрузка истории…</p>;
  if (result.status === "error") return (
    <div className="section-actions">
      <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить историю.")}</p>
      <button className="workspace-button" type="button" onClick={reload}>Повторить</button>
    </div>
  );

  const { events, total } = result.data;
  return (
    <>
      {events.length === 0 ? <p>Событий пока нет.</p> : (
        <ul className="history-list timeline-list">
          {events.map((event) => (
            <li key={`${event.kind}-${event.id}`}>
              <details>
                <summary>
                  <span className="timeline-kind">{labels[event.kind]}</span>
                  <span>{event.kind === "record" ? event.title : `№${event.id}`}</span>
                  {event.occurred_at && <time dateTime={event.occurred_at}>{dateFormat.format(new Date(event.occurred_at))}</time>}
                </summary>
                {event.appointment_status && <p>{appointmentLabels[event.appointment_status]}</p>}
                {event.ends_at && <p>Окончание: {dateFormat.format(new Date(event.ends_at))}</p>}
                {event.kind === "record" && event.detail && <p>{event.detail}</p>}
                {event.description && <p>{event.description}</p>}
                {event.kind === "consultation" && event.detail && (
                  <>
                    <h3>Ответ ИИ</h3>
                    <p>Информационный ответ. Диагноз определяет врач.</p>
                    <ConsultationAnalysis text={event.detail} />
                  </>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}
      {(offset > 0 || total > pageSize) && (
        <div className="section-actions">
          <button type="button" className="workspace-button" disabled={offset === 0} onClick={() => onChange(offset - pageSize)}>Назад</button>
          <span>Страница {offset / pageSize + 1}</span>
          <button type="button" className="workspace-button" disabled={offset + pageSize >= total} onClick={() => onChange(offset + pageSize)}>Далее</button>
        </div>
      )}
    </>
  );
}

export default function PatientTimeline({ patientId }: { patientId: number }) {
  const loadPatient = useCallback((signal: AbortSignal) => getPatient(patientId, signal), [patientId]);
  const { result, reload } = useRequest(loadPatient);
  const [kind, setKind] = useState<EventKind | "">("");

  return (
    <>
      <nav className="section-actions record-links" aria-label="Пациент">
        <a href="#/patients">К списку пациентов</a>
        {result.status === "success" && (
          <>
            <a href={`#/patients/${patientId}/records`}>Медзаписи</a>
            <a href={`#/consultations?patient=${patientId}`}>Новая ИИ-консультация</a>
            <a href={`#/appointments?patient=${patientId}`}>Записать на приём</a>
          </>
        )}
      </nav>
      <section className="workspace-panel" aria-label="Карточка пациента">
        {result.status === "loading" && <p role="status">Загрузка пациента…</p>}
        {result.status === "error" && (
          <div className="section-actions">
            <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить пациента.")}</p>
            <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
          </div>
        )}
        {result.status === "success" && (
          <>
            <h2>{result.data.full_name}</h2>
            <div className="section-actions timeline-filter">
              <label htmlFor="timeline-kind">Тип события</label>
              <select id="timeline-kind" value={kind} onChange={(event) => setKind(event.target.value as EventKind | "")}>
                <option value="">Все события</option>
                <option value="record">Медзаписи</option>
                <option value="consultation">ИИ-консультации</option>
                <option value="appointment">Приёмы</option>
              </select>
            </div>
            <EventList key={kind} patientId={patientId} kind={kind} />
          </>
        )}
      </section>
    </>
  );
}
