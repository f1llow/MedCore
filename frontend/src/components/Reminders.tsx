import { useState } from "react";
import { Bell } from "lucide-react";
import { getAppointments } from "../api/appointments";
import { getPatients } from "../api/patients";
import { dateAt } from "../calendarDates";
import { useRequest } from "../useRequest";

const when = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short" });

async function upcoming(signal: AbortSignal) {
  const now = new Date();
  const visits = await getAppointments(now.toISOString(), dateAt(now, 7).toISOString(), signal);
  const scheduled = visits.filter(v => v.status === "scheduled" && new Date(v.starts_at) >= now);
  if (!scheduled.length) return [];
  const patients = await getPatients(signal);
  const names = new Map(patients.map(p => [p.id, p.full_name]));
  return scheduled.map(visit => ({ ...visit, name: names.get(visit.patient_id) }));
}

function UpcomingVisits() {
  const { result, reload } = useRequest(upcoming);
  if (result.status === "loading") return <p role="status">Загрузка…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить повторно</button>;
  if (!result.data.length) return <p>На ближайшие семь дней записей нет.</p>;
  return (
    <ul className="history-list">
      {result.data.map(visit => (
        <li key={visit.id}>
          <a href={"#/patients/" + visit.patient_id} onClick={event => event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover()}>
            {visit.name}
          </a>
          <p>{when.format(new Date(visit.starts_at))}</p>
        </li>
      ))}
    </ul>
  );
}

export default function Reminders() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="workspace-button" popoverTarget="reminders" aria-label="Напоминания" title="Напоминания">
        <Bell size={18} />
      </button>
      <section id="reminders" className="workspace-panel" popover="auto"
        onToggle={event => setOpen(event.newState === "open")} aria-label="Напоминания">
        <h2>Ближайшие приёмы</h2>
        <p>Личный календарь · 7 дней</p>
        {open && <UpcomingVisits />}
      </section>
    </>
  );
}
