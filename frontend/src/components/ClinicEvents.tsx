import { useCallback, useState } from "react";
import api from "../api/client";
import { useRequest } from "../useRequest";

interface EventRow {
  id: number;
  created_at: string;
  actor: string;
  actor_id: number;
  action: string;
  object_id: number | null;
}

function Events({ clinicId, before, navigate }: {
  clinicId: number;
  before?: number;
  navigate: (cursor?: number) => void;
}) {
  const load = useCallback(async (signal: AbortSignal) => {
    const { data } = await api.get<{ events: EventRow[]; more: boolean }>(
      `/clinics/${clinicId}/events`, { params: { before }, signal },
    );
    return data;
  }, [clinicId, before]);
  const { result, reload } = useRequest(load);
  if (result.status === "loading") return <p role="status">Загрузка журнала…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить журнал повторно</button>;
  const { events, more } = result.data;
  return (
    <>
      {!events.length && <p>Действий пока нет.</p>}
      <ul className="history-list">
        {events.map(row => (
          <li className="clinic-visit" key={row.id}>
            <strong>{row.action}{row.object_id && " №" + row.object_id}</strong>
            <span>{row.actor} · ID {row.actor_id}
              <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("ru")}</time>
            </span>
          </li>
        ))}
      </ul>
      <div className="section-actions">
        <button className="workspace-button" onClick={() => before ? navigate() : reload()}>
          {before ? "К последним событиям" : "Обновить журнал"}
        </button>
        {more && <button className="workspace-button" onClick={() => navigate(events[events.length - 1].id)}>Показать более ранние</button>}
      </div>
    </>
  );
}

export default function ClinicEvents({ clinicId }: { clinicId: number }) {
  const [open, setOpen] = useState(false);
  const [before, setBefore] = useState<number>();
  return (
    <details className="workspace-panel clinic-disclosure" onToggle={event => {
      setOpen(event.currentTarget.open);
      setBefore(undefined);
    }}>
      <summary>Журнал действий сотрудников</summary>
      {open && <Events key={before} clinicId={clinicId} before={before} navigate={setBefore} />}
    </details>
  );
}
