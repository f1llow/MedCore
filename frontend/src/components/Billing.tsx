import { useCallback, useState, type FormEvent } from "react";
import { money, type Invoice } from "../api/billing";
import api, { getErrorMessage } from "../api/client";
import { dateAt, mondayOf } from "../calendarDates";
import { useRequest } from "../useRequest";

interface Service { id: number; name: string; price: number }
interface Report {
  services: Service[];
  visits: (Invoice & { id: number; full_name: string; starts_at: string })[];
  revenue: number | null;
}

const period = new Intl.DateTimeFormat("ru", { dateStyle: "medium" });
const date = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });

function Week({ path, start, shift }: { path: string; start: Date; shift: (days: number) => void }) {
  const load = useCallback(async (signal: AbortSignal) => {
    const params = { start: start.toISOString(), end: dateAt(start, 7).toISOString() };
    return (await api.get<Report>(path, { params, signal })).data;
  }, [path, start]);
  const { result, reload } = useRequest(load);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(action: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(message);
      reload();
    } catch (reason) {
      setError(getErrorMessage(reason, "Проверьте состояние счёта перед повторной попыткой."));
    } finally {
      setBusy(false);
    }
  }

  if (result.status === "loading") return <p role="status">Загрузка счетов…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить счета повторно</button>;
  const { services, visits, revenue } = result.data;
  const unpaid = visits.filter(v => v.invoice_id && !v.paid_at).reduce((sum, v) => sum + (v.amount ?? 0), 0);

  function price(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name")).trim();
    const price = Math.round(Number(String(data.get("price")).replace(",", ".")) * 100);
    if (!name || price <= 0 || price > 1_000_000_000) {
      setError("Укажите название и цену от 0,01 до 10 000 000 ₽.");
      return;
    }
    const existing = services.find(s => s.name === name);
    if (existing && !window.confirm("Изменить цену услуги «" + name + "» на " + money(price) + "?")) return;
    save(() => api.put(path + "/services", { name, price }), "Цена сохранена.");
  }

  return (
    <>
      <div className="section-actions entry-actions">
        <strong>{period.formatRange(start, dateAt(start, 6))}</strong>
        <button className="workspace-button" disabled={busy} onClick={() => shift(-7)}>Неделей раньше</button>
        <button className="workspace-button" disabled={busy} onClick={() => shift(7)}>Неделей позже</button>
        <button className="workspace-button" disabled={busy} onClick={reload}>Обновить счета</button>
      </div>
      {revenue !== null && (
        <dl className="stats entry-actions">
          <div className="stat-card"><dt>Получено за неделю</dt><dd>{money(revenue)}</dd></div>
          <div className="stat-card"><dt>Долг за визиты недели</dt><dd>{money(unpaid)}</dd></div>
        </dl>
      )}
      <h3 className="entry-actions">Прайс-лист</h3>
      {services.map(s => <p key={s.id}>{s.name} · {money(s.price)}</p>)}
      {!services.length && <p>Руководитель может добавить первую услугу.</p>}
      {revenue !== null && (
        <form className="workspace-form entry-actions" onSubmit={price}>
          <div className="workspace-fields">
            <label>Название услуги<input required name="name" list="services" maxLength={120} /></label>
            <datalist id="services">{services.map(s => <option key={s.id} value={s.name} />)}</datalist>
            <label>Цена в рублях<input name="price" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" required /></label>
          </div>
          <button className="workspace-button" disabled={busy}>Сохранить цену</button>
        </form>
      )}
      {error && <p role="alert" className="workspace-error entry-actions">{error}</p>}
      {notice && <p role="status" className="workspace-notice entry-actions">{notice}</p>}
      <h3 className="entry-actions">Завершённые приёмы</h3>
      {!visits.length && <p>За эту неделю завершённых приёмов нет.</p>}
      <ul className="history-list">
        {visits.map(v => (
          <li key={v.id} className="clinic-visit">
            <strong>{v.full_name} · {date.format(new Date(v.starts_at))}</strong>
            {v.invoice_id ? (
              <>
                <p>Счёт №{v.invoice_id} · {v.service_name} · {money(v.amount!)}</p>
                {v.paid_at ? <p>Оплачен · {date.format(new Date(v.paid_at))}</p> :
                  <button className="workspace-button" disabled={busy} onClick={() => {
                    if (window.confirm("Подтвердить получение " + money(v.amount!) + " по счёту №" + v.invoice_id + "?")) {
                      save(() => api.post(path + "/invoices/" + v.invoice_id + "/pay"), "Оплата учтена.");
                    }
                  }}>Отметить оплату</button>}
              </>
            ) : services.length ? (
              <form className="workspace-form" onSubmit={event => {
                event.preventDefault();
                const id = Number(new FormData(event.currentTarget).get("service"));
                const service = services.find(s => s.id === id);
                if (service && window.confirm("Выставить счёт за «" + service.name + "» на " + money(service.price) + "?")) {
                  save(() => api.post(path + "/visits/" + v.id, { service_id: id, price: service.price }), "Счёт выставлен.");
                }
              }}>
                <label>Услуга<select name="service" defaultValue="" required>
                  <option value="">Выберите услугу</option>
                  {services.map(s => <option key={s.id} value={s.id}>{s.name} · {money(s.price)}</option>)}
                </select></label>
                <button className="workspace-button primary-action" disabled={busy}>Выставить счёт</button>
              </form>
            ) : <p>Счёт не выставлен</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function Billing({ clinicId }: { clinicId: number }) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(() => mondayOf(new Date()));
  return (
    <details className="workspace-panel clinic-disclosure billing" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Услуги и счета</summary>
      {open && <Week key={start.toISOString()} path={"/clinics/" + clinicId + "/billing"} start={start}
        shift={days => setStart(dateAt(start, days))} />}
    </details>
  );
}
