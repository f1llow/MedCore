import { useCallback, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { appointmentLabels, getAppointments } from "../api/appointments";
import { getPatients } from "../api/patients";
import { dateAt, mondayOf } from "../calendarDates";
import { useRequest } from "../useRequest";

const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
const weekday = new Intl.DateTimeFormat("ru", { weekday: "short" });
const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

function Week({ start, today }: { start: Date; today: Date }) {
  const [selected, select] = useState((today.getDay() + 6) % 7);
  const load = useCallback(async (signal: AbortSignal) => {
    const [appointments, patients] = await Promise.all([
      getAppointments(start.toISOString(), dateAt(start, 7).toISOString(), signal),
      getPatients(signal),
    ]);
    return { appointments, names: new Map(patients.map(p => [p.id, p.full_name])) };
  }, [start]);
  const { result, reload } = useRequest(load);
  if (result.status === "loading") return <p role="status">Загрузка расписания…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить расписание повторно</button>;
  const { appointments, names } = result.data;
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = dateAt(start, index);
    const visits = appointments.filter(v => new Date(v.starts_at).toDateString() === day.toDateString());
    return { day, visits, count: visits.filter(v => v.status !== "cancelled").length };
  });
  const peak = Math.max(1, ...days.map(d => d.count));
  const current = days[selected];
  return (
    <div className="week-content">
      <div>
        <div className="bars">
          {days.map(({ day, count }, index) => (
            <button key={index} aria-pressed={selected === index} onClick={() => select(index)}
              aria-label={date.format(day) + ", приёмов " + count}>
              <b>{count}</b>
              <span style={{ height: Math.max(3, count / peak * 108) }} />
              {weekday.format(day)} {day.getDate()}
            </button>
          ))}
        </div>
        <small>Приёмы по дням без отменённых</small>
      </div>
      <section className="day-list">
        <h3>{date.format(current.day)}</h3>
        {!current.visits.length && <p>На этот день записей нет.</p>}
        {current.visits.map(v => (
          <a key={v.id} href={"#/patients/" + v.patient_id}>
            <time>{time.format(new Date(v.starts_at))}</time>
            <span>{names.get(v.patient_id)}<small>{appointmentLabels[v.status]}</small></span>
            <ArrowUpRight size={16} />
          </a>
        ))}
      </section>
    </div>
  );
}

export default function WeekOverview() {
  const [today, setToday] = useState(() => new Date());
  const [start, setStart] = useState(() => mondayOf(today));
  return (
    <section className="workspace-panel week-overview" aria-label="Приёмы по дням">
      <div className="section-actions">
        <h2>Приёмы · {date.formatRange(start, dateAt(start, 6))}</h2>
        <button className="workspace-button" aria-label="Предыдущая неделя" onClick={() => setStart(dateAt(start, -7))}><ChevronLeft size={16} /></button>
        <button className="workspace-button" onClick={() => {
          const now = new Date();
          setToday(now);
          setStart(mondayOf(now));
        }}>Сегодня</button>
        <button className="workspace-button" aria-label="Следующая неделя" onClick={() => setStart(dateAt(start, 7))}><ChevronRight size={16} /></button>
        <a href="#/appointments">Календарь ↗</a>
      </div>
      <Week key={start.toISOString() + today.toISOString()} start={start} today={today} />
    </section>
  );
}
