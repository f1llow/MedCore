import { useCallback, useState, type FormEvent } from "react";
import {
  addClinicPatient, clinicRoles, createClinic, getClinicRoster, inviteEmployee, joinClinic, listClinics,
  type ClinicInfo, type EmployeeRole, type RegistryPatient,
} from "../api/clinics";
import { getErrorMessage } from "../api/client";
import { useRequest } from "../useRequest";
import ClinicSchedule from "./ClinicSchedule";

function InviteForm({ clinicId }: { clinicId: number }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<EmployeeRole>("doctor");
  const [invite, setInvite] = useState<{ token: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setInvite(null);
    setError("");
    try {
      setInvite(await inviteEmployee(clinicId, email.trim(), role));
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось создать приглашение."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="workspace-panel clinic-disclosure">
      <summary>Пригласить сотрудника</summary>
      <form className="workspace-form entry-actions" aria-label="Приглашение сотрудника" onSubmit={submit}>
        <div className="workspace-fields">
          <label>Email сотрудника<input value={email} required type="email" autoComplete="off"
            onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Роль сотрудника
            <select value={role} onChange={(event) => setRole(event.target.value === "doctor" ? "doctor" : "receptionist")}>
              <option value="doctor">Врач</option>
              <option value="receptionist">Регистратор</option>
            </select>
          </label>
        </div>
        <button type="submit" className="workspace-button" disabled={busy}>Создать код</button>
        {error && <p className="workspace-error" role="alert">{error}</p>}
      </form>
      {invite && (
        <div className="workspace-form entry-actions">
          <p>Передайте код сотруднику. Он действует до {new Date(invite.expires_at).toLocaleString("ru-RU")}.</p>
          <label>Код для сотрудника<input readOnly value={invite.token} onFocus={(event) => event.target.select()} /></label>
        </div>
      )}
    </details>
  );
}

function Registry({ clinicId, patients, onAdded }: {
  clinicId: number;
  patients: RegistryPatient[];
  onAdded: () => void;
}) {
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!fullName.trim()) {
      setError("Введите имя пациента.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await addClinicPatient(clinicId, fullName.trim(), birthDate || null);
      setFullName("");
      setBirthDate("");
      onAdded();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось добавить пациента."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="workspace-panel clinic-disclosure">
      <summary>Регистратура · {patients.length}</summary>
      <form className="workspace-form entry-actions" aria-label="Добавить пациента клиники" onSubmit={submit}>
        <div className="workspace-fields">
          <label>ФИО пациента<input value={fullName} required maxLength={255} onChange={(event) => setFullName(event.target.value)} /></label>
          <label>Дата рождения<input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} /></label>
        </div>
        <button type="submit" className="workspace-button" disabled={busy}>Добавить в регистратуру</button>
        {error && <p className="workspace-error" role="alert">{error}</p>}
      </form>
      {patients.length > 0 && (
        <ul className="history-list entry-actions">
          {patients.map((patient) => (
            <li className="clinic-visit" key={patient.id}>
              <strong>{patient.full_name}</strong> · ID {patient.id}{patient.birth_date && ` · ${patient.birth_date.split("-").reverse().join(".")}`}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function StaffWorkspace({ clinic }: { clinic: ClinicInfo }) {
  const load = useCallback((signal: AbortSignal) => getClinicRoster(clinic.id, signal), [clinic.id]);
  const { result, reload } = useRequest(load);
  if (result.status === "loading") return <p role="status">Загрузка регистратуры…</p>;
  if (result.status === "error") return (
    <section className="workspace-panel section-actions">
      <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить регистратуру.")}</p>
      <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
    </section>
  );

  return (
    <>
      {clinic.role === "manager" && <InviteForm clinicId={clinic.id} />}
      <Registry clinicId={clinic.id} patients={result.data.patients} onAdded={reload} />
      <div className="section-actions clinic-roster-refresh">
        <span>Врачей в клинике: {result.data.doctors.length}</span>
        <button className="workspace-button" type="button" onClick={reload}>Обновить список врачей и пациентов</button>
      </div>
      <ClinicSchedule clinic={clinic} roster={result.data} />
    </>
  );
}

export default function ClinicWorkspace() {
  const { result, reload } = useRequest(listClinics);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [clinicName, setClinicName] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>, mode: "create" | "join") => {
    event.preventDefault();
    if (busy) return;
    const value = (mode === "create" ? clinicName : token).trim();
    if (!value) {
      setError(mode === "create" ? "Укажите название клиники." : "Введите код приглашения.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = mode === "create" ? await createClinic(value) : await joinClinic(value);
      setSelectedId(updated.id);
      setClinicName("");
      setToken("");
      setNotice(mode === "create" ? "Клиника создана." : "Приглашение принято.");
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось открыть рабочее пространство."));
    } finally {
      setBusy(false);
    }
  };

  const clinics = result.status === "success" ? result.data : [];
  const selected = clinics.find(({ id }) => id === selectedId) ?? clinics[0];

  return (
    <div className="clinic-workspace">
      <section className="workspace-panel" aria-label="Рабочее пространство">
        {result.status === "loading" && <p role="status">Загрузка клиник…</p>}
        {result.status === "error" && (
          <div className="section-actions">
            <p role="alert">Не удалось загрузить клиники.</p>
            <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
          </div>
        )}
        {result.status === "success" && (
          <>
            {selected ? (
              <div className="section-actions timeline-filter">
                <label htmlFor="active-clinic">Рабочее пространство</label>
                <select id="active-clinic" value={selected.id} disabled={busy} onChange={(event) => setSelectedId(Number(event.target.value))}>
                  {clinics.map((clinic) => <option value={clinic.id} key={clinic.id}>{clinic.name} · {clinicRoles[clinic.role]}</option>)}
                </select>
              </div>
            ) : <p>Создайте клинику или примите приглашение сотрудника.</p>}
            <details className="clinic-disclosure">
              <summary>Создать клинику</summary>
              <form className="workspace-form entry-actions" aria-label="Создание клиники" onSubmit={(event) => submit(event, "create")}>
                <label>Название клиники<input value={clinicName} required maxLength={120} onChange={(event) => setClinicName(event.target.value)} /></label>
                <button type="submit" className="workspace-button" disabled={busy}>Создать рабочее пространство</button>
              </form>
            </details>
            <details className="clinic-disclosure">
              <summary>Принять приглашение</summary>
              <form className="workspace-form entry-actions" aria-label="Вход в клинику по коду" onSubmit={(event) => submit(event, "join")}>
                <label>Код приглашения<input value={token} required maxLength={100} onChange={(event) => setToken(event.target.value)} /></label>
                <button type="submit" className="workspace-button" disabled={busy}>Войти в клинику</button>
              </form>
            </details>
          </>
        )}
        {notice && <p className="workspace-notice entry-actions" role="status">{notice}</p>}
        {error && <p className="workspace-error entry-actions" role="alert">{error}</p>}
      </section>
      {selected && (selected.role === "doctor"
        ? <ClinicSchedule key={selected.id} clinic={selected} />
        : <StaffWorkspace key={selected.id} clinic={selected} />)}
    </div>
  );
}
