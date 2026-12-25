import { useCallback, useState, type FormEvent } from "react";
import api, { getErrorMessage } from "../api/client";
import { clinicRoles, type ClinicRole } from "../api/clinics";
import { money } from "../api/billing";
import { dateAt, mondayOf } from "../calendarDates";
import { useRequest } from "../useRequest";

type Employee = { id: number; name: string; role: ClinicRole };
type Branch = {
  id: number;
  name: string;
  address: string | null;
  staff: Employee[];
  scheduled: number;
  completed: number;
  cancelled: number;
  revenue: number;
  unpaid: number;
};
type Network = { root_id: number; branches: Branch[] };
type Draft = { id?: number; name: string; address: string };
const dates = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium" });

function Overview({ data, current, open, edit }: {
  data: Network; current: number; open: (id: number) => void; edit: (draft: Draft) => void;
}) {
  const [search, setSearch] = useState("");
  const { branches, root_id } = data;
  const staff = new Set(branches.flatMap(b => b.staff.map(person => person.id)));
  const sum = (key: "revenue" | "unpaid" | "completed" | "scheduled" | "cancelled") =>
    branches.reduce((total, b) => total + b[key], 0);
  const query = search.trim().toLocaleLowerCase();
  const visible = branches.filter(b => [b.name, b.address, ...b.staff.map(person => person.name)]
    .some(value => value?.toLocaleLowerCase().includes(query)));
  return (
    <>
      <div className="network-totals" aria-label="Итого по сети">
        <div>Поступления<strong>{money(sum("revenue"))}</strong></div>
        <div>К оплате<strong>{money(sum("unpaid"))}</strong></div>
        <div>Завершено<strong>{sum("completed")}</strong></div>
        <div>Запланировано<strong>{sum("scheduled")}</strong></div>
        <div>Отменено<strong>{sum("cancelled")}</strong></div>
        <div>Сотрудники<strong>{staff.size}</strong></div>
      </div>
      <p>Поступления считаются по дате оплаты, остальные суммы и приёмы по дате визита.
        Сотрудник нескольких филиалов учитывается в итоге один раз.</p>
      <label>Поиск по филиалам и сотрудникам
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Название, адрес или имя" />
      </label>
      {!visible.length && <p>Совпадений нет.</p>}
      <div className="network-cards">
        {visible.map(b => (
          <article className="network-card" key={b.id} aria-label={b.name}>
            <small>{b.id === root_id ? "Основная клиника" : "Филиал"}{b.id === current && " · Вы здесь"}</small>
            <h3>{b.name}</h3>
            <p>{b.address || "Адрес пока не указан"}</p>
            <p>Поступления · <strong>{money(b.revenue)}</strong></p>
            <p>К оплате · {money(b.unpaid)}</p>
            <p>Завершено · {b.completed} / В плане · {b.scheduled} / Отменено · {b.cancelled}</p>
            <details className="clinic-disclosure">
              <summary>Сотрудники · {b.staff.length}</summary>
              {b.staff.map(person => <p key={person.id}>{person.name} · {clinicRoles[person.role]}</p>)}
            </details>
            <div className="section-actions">
              {b.id !== current && <button type="button" className="workspace-button primary-action" onClick={() => open(b.id)}>Открыть</button>}
              <button type="button" className="workspace-button" onClick={() => edit({ id: b.id, name: b.name, address: b.address ?? "" })}>Изменить</button>
            </div>
          </article>
        ))}
      </div>
      <p>Чтобы добавить сотрудника, откройте нужный филиал и выберите «Пригласить сотрудника».</p>
    </>
  );
}

function NetworkPanel({ clinicId, open, changed }: {
  clinicId: number; open: (id: number) => void; changed: () => void;
}) {
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const path = "/clinics/" + clinicId + "/branches";
  const load = useCallback(async (signal: AbortSignal) => {
    const params = { start: week.toISOString(), end: dateAt(week, 7).toISOString() };
    return (await api.get<Network>(path, { params, signal })).data;
  }, [path, week]);
  const { result, reload } = useRequest(load);

  function edit(value: Draft | null) {
    setNotice("");
    setError("");
    setDraft(value);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    const payload = { name: draft.name.trim(), address: draft.address.trim() };
    setBusy(true);
    setError("");
    try {
      if (draft.id) await api.put(path + "/" + draft.id, payload);
      else await api.post(path, payload);
      setDraft(null);
      setNotice(draft.id ? "Изменения сохранены." : "Филиал создан.");
      changed();
      reload();
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось сохранить филиал."));
    } finally {
      setBusy(false);
    }
  }

  function shift(days: number) {
    setWeek(dateAt(week, days));
    reload();
  }

  return (
    <div className="workspace-form entry-actions">
      {draft ? (
        <form className="workspace-form" aria-label="Данные филиала" onSubmit={save}>
          <label>Название филиала<input value={draft.name} required maxLength={120} disabled={busy}
            onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>Адрес филиала<input value={draft.address} required maxLength={240} disabled={busy}
            onChange={e => setDraft({ ...draft, address: e.target.value })} /></label>
          {!draft.id && <p>У филиала будут свои пациенты, расписание и цены. Сотрудников можно пригласить после создания.</p>}
          {error && <p className="workspace-error" role="alert">{error}</p>}
          <div className="section-actions">
            <button className="workspace-button primary-action" disabled={busy || !draft.name.trim() || !draft.address.trim()}>Сохранить филиал</button>
            <button className="workspace-button" type="button" disabled={busy} onClick={() => edit(null)}>Отмена</button>
          </div>
        </form>
      ) : (
        <>
          <div className="section-actions">
            <button className="workspace-button primary-action" onClick={() => edit({ name: "", address: "" })}>Добавить филиал</button>
            <button className="workspace-button" onClick={reload}>Обновить сводку</button>
          </div>
          {notice && <p role="status">{notice}</p>}
          <div className="section-actions">
            <button className="workspace-button" onClick={() => shift(-7)} aria-label="Сводка неделей ранее">←</button>
            <strong>{dates.formatRange(week, dateAt(week, 6))}</strong>
            <button className="workspace-button" onClick={() => shift(7)} aria-label="Сводка неделей позже">→</button>
          </div>
          {result.status === "loading" && <p role="status">Загрузка сводки…</p>}
          {result.status === "error" && <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить сводку.")}</p>}
          {result.status === "success" && <Overview data={result.data} current={clinicId} open={open} edit={edit} />}
        </>
      )}
    </div>
  );
}

export default function Branches(props: Parameters<typeof NetworkPanel>[0]) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="workspace-panel clinic-disclosure" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Филиалы и сводка по сети</summary>
      {expanded && <NetworkPanel {...props} />}
    </details>
  );
}
