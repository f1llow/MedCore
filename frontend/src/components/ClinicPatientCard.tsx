import { useCallback, useState } from "react";
import Documents from "./Documents";
import { visitLabel } from "../api/clinics";
import type { AppointmentStatus } from "../api/appointments";
import { getPatientVisitHistory } from "../api/clinics";
import { getErrorMessage } from "../api/client";
import { useRequest } from "../useRequest";

const visitFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
const birthDateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeZone: "UTC" });
const pageSize = 20;

type HistoryQuery = { status: AppointmentStatus | ""; offset: number };

function HistoryPage({ clinicId, patientId, query, onChange }: {
  clinicId: number;
  patientId: number;
  query: HistoryQuery;
  onChange: (query: HistoryQuery) => void;
}) {
  const { status, offset } = query;
  const load = useCallback((signal: AbortSignal) =>
    getPatientVisitHistory(clinicId, patientId, status, offset, pageSize, signal),
    [clinicId, patientId, status, offset],
  );
  const { result, reload } = useRequest(load);

  if (result.status === "loading") return <p role="status">Загрузка карты пациента…</p>;
  if (result.status === "error") return (
    <div className="section-actions">
      <p role="alert">{getErrorMessage(result.error, "Не удалось открыть карту пациента.")}</p>
      <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
    </div>
  );

  const { patient, visits, total } = result.data;
  return (
    <>
      <h2>{patient.full_name}</h2>
      <p>Дата рождения {patient.birth_date
        ? <time dateTime={patient.birth_date}>{birthDateFormat.format(new Date(patient.birth_date))}</time>
        : "не указана"}</p>
      {result.data.can_read_documents && <Documents patientId={patientId} />}
      <div className="section-actions timeline-filter entry-actions">
        <label htmlFor="clinic-history-status">Статус визита</label>
        <select id="clinic-history-status" value={status} onChange={(event) => {
          onChange({ status: event.target.value as AppointmentStatus | "", offset: 0 });
        }}>
          <option value="">Все визиты</option>
          <option value="scheduled">Запланированные</option>
          <option value="completed">Завершённые</option>
          <option value="cancelled">Отменённые</option>
        </select>
      </div>
      {visits.length === 0 ? <p>Визитов по этому фильтру пока нет.</p> : (
        <ul className="history-list entry-actions">
          {visits.map((visit) => (
            <li className="clinic-visit" key={visit.id}>
              <p>
                <time dateTime={visit.starts_at}>{visitFormat.formatRange(new Date(visit.starts_at), new Date(visit.ends_at))}</time>
                {" · "}<span>{visitLabel(visit)}</span>
              </p>
              <p>Врач: {visit.doctor_name}</p>
              {visit.summary && (
                <details>
                  <summary>Итог визита</summary>
                  <p className="analysis-text">{visit.summary}</p>
                  {visit.patient_report && <p className="analysis-text">Для пациента · {visit.patient_report}</p>}
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {(offset > 0 || total > pageSize) && (
        <div className="section-actions entry-actions">
          <button type="button" className="workspace-button" disabled={offset === 0}
            onClick={() => onChange({ status, offset: offset - pageSize })}>Назад</button>
          <span>Страница {offset / pageSize + 1}</span>
          <button type="button" className="workspace-button" disabled={offset + pageSize >= total}
            onClick={() => onChange({ status, offset: offset + pageSize })}>Далее</button>
        </div>
      )}
    </>
  );
}

export default function ClinicPatientCard({ clinicId, patientId }: { clinicId: number; patientId: number }) {
  const [query, setQuery] = useState<HistoryQuery>({ status: "", offset: 0 });
  return (
    <>
      <nav className="section-actions record-links" aria-label="Пациент клиники">
        <a href={`#/clinic?clinic=${clinicId}`}>К расписанию клиники</a>
      </nav>
      <section className="workspace-panel" aria-label="Карта пациента клиники">
        <HistoryPage key={`${query.status}-${query.offset}`} clinicId={clinicId} patientId={patientId} query={query} onChange={setQuery} />
      </section>
    </>
  );
}
