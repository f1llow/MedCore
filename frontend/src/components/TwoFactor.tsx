import { useState, type FormEvent } from "react";
import api, { getErrorMessage } from "../api/client";
import { setAccessToken } from "../api/session";

interface Setup {
  ticket: string;
  qr: string;
  secret: string;
  recovery: string;
}

export default function TwoFactor({ enabled }: { enabled: boolean }) {
  const [setup, setSetup] = useState<Setup>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    setError("");
    setBusy(true);
    try {
      if (!enabled && !setup) {
        const { data } = await api.post<Setup>("/auth/two-factor/setup", { password });
        setSetup(data);
      } else {
        const { data } = await api.post<{ access_token: string }>("/auth/two-factor/change", {
          password, ticket: setup?.ticket, code: String(form.get("code")).trim(),
        });
        setAccessToken(data.access_token);
      }
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось изменить настройки входа."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="factor" aria-label="Двухфакторный вход">
      <h2>Двухфакторный вход</h2>
      <p>{enabled ? "Включён. Для отключения введите пароль и новый код." : "Выключен. Подключите приложение для одноразовых кодов."}</p>
      <form className="workspace-form entry-actions" onSubmit={submit}>
        <label>Текущий пароль
          <input type="password" name="password" autoComplete="current-password" disabled={busy} required />
        </label>
        {setup && (
          <>
            <p>Отсканируйте QR-код в приложении в течение 10 минут.</p>
            <img width="220" alt="QR-код для подключения приложения" src={"data:image/svg+xml;base64," + setup.qr} />
            <details><summary>Ключ для ручного ввода</summary><code>{setup.secret}</code></details>
            <label>Резервный код<input readOnly value={setup.recovery} onFocus={event => event.target.select()} /></label>
            <p>Сохраните его отдельно. Он отключит защиту при потере телефона.</p>
          </>
        )}
        {(enabled || setup) && <label>Код подтверждения
          <input name="code" autoComplete="one-time-code" required maxLength={64} disabled={busy} />
        </label>}
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <div className="section-actions">
          <button className="workspace-button primary-action" disabled={busy}>
            {enabled ? "Отключить" : setup ? "Код сохранён, включить" : "Получить QR-код"}
          </button>
          {setup && <button type="button" className="workspace-button" disabled={busy} onClick={() => {
            setSetup(undefined);
            setError("");
          }}>Отмена</button>}
        </div>
      </form>
    </section>
  );
}
