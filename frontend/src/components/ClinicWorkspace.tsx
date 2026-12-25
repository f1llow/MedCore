import { useCallback, useState, type FormEvent } from "react";
import {
  addClinicPatient, clinicRoles, createClinic, getClinicRoster, inviteEmployee, joinClinic, listClinics,
  type ClinicInfo, type EmployeeRole, type RegistryPatient,
} from "../api/clinics";
import api, { getErrorMessage } from "../api/client";
import { useRequest } from "../useRequest";
import Branches from "./Branches";
import Billing from "./Billing";
import ClinicEvents from "./ClinicEvents";
import ClinicSchedule from "./ClinicSchedule";
import ClinicPatientCard from "./ClinicPatientCard";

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

function PatientInvite({ clinicId, patientId }: { clinicId: number; patientId: number }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = new FormData(event.currentTarget).get("email");
    setBusy(true);
    setError("");
    setCode("");
    try {
      const response = await api.post<{ token: string }>(`/clinics/${clinicId}/patients/${patientId}/invite`, { email });
      setCode(response.data.token);
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось создать код."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Доступ к кабинету пациента</summary>
      <form className="workspace-form entry-actions" onSubmit={issue}>
        <label>Email пациента<input type="email" name="email" required disabled={busy} onChange={() => setCode("")} /></label>
        <button className="workspace-button" disabled={busy}>Выдать код на сутки</button>
        {code && <label>Код для пациента<input value={code} readOnly onFocus={event => event.target.select()} /></label>}
        {error && <p role="alert">{error}</p>}
      </form>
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
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const query = search.trim().toLowerCase();
  const matches = patients.filter(({ full_name }) => full_name.toLowerCase().includes(query));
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
        <>
          <div className="workspace-form entry-actions">
            <label>Поиск в регистратуре<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          </div>
          {matches.length === 0 ? <p className="entry-actions">Пациенты не найдены.</p> : (
            <ul className="history-list entry-actions">
              {matches.map((patient) => (
                <li className="clinic-visit" key={patient.id}>
                  <a href={`#/clinic/${clinicId}/patients/${patient.id}`}>{patient.full_name}</a>
                  <span>ID {patient.id}{patient.birth_date && ` · ${patient.birth_date.split("-").reverse().join(".")}`}</span>
                  <PatientInvite clinicId={clinicId} patientId={patient.id} />
                </li>
              ))}
            </ul>
          )}
        </>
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
      {clinic.role === "receptionist" && <Registry clinicId={clinic.id} patients={result.data.patients} onAdded={reload} />}
      {clinic.role === "manager" && <InviteForm clinicId={clinic.id} />}
      {clinic.role === "manager" && <ClinicEvents clinicId={clinic.id} />}
      {clinic.role === "manager" && <Billing clinicId={clinic.id} />}
      {clinic.role === "manager" && <Registry clinicId={clinic.id} patients={result.data.patients} onAdded={reload} />}
      <div className="section-actions clinic-roster-refresh">
        <span>Врачей в клинике: {result.data.doctors.length}</span>
        <button className="workspace-button" type="button" onClick={reload}>Обновить список врачей и пациентов</button>
      </div>
      <ClinicSchedule clinic={clinic} roster={result.data} />
      {clinic.role === "receptionist" && <Billing clinicId={clinic.id} />}
    </>
  );
}

function ClinicList({ initialClinicId }: { initialClinicId: number | null }) {
  const { result, reload, refresh } = useRequest(listClinics);
  const [selectedId, setSelectedId] = useState(initialClinicId);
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

  function openClinic(id: number) {
    setSelectedId(id);
    setNotice("");
    window.location.hash = "#/clinic?clinic=" + id;
  }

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
                <h2>{{ manager: "Кабинет руководителя", receptionist: "Кабинет регистратора", doctor: "Кабинет врача" }[selected.role]}</h2>
                <label htmlFor="active-clinic">Рабочее пространство</label>
                <select id="active-clinic" value={selected.id} disabled={busy} onChange={(event) => openClinic(Number(event.target.value))}>
                  {clinics.map((clinic) => <option value={clinic.id} key={clinic.id}>{clinic.name} · {clinicRoles[clinic.role]}</option>)}
                </select>
                {selected.address && <span>{selected.address}</span>}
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
      {selected?.role === "manager" && <Branches key={"network-" + selected.id} clinicId={selected.id}
        changed={() => { setSelectedId(selected.id); refresh(); }} open={openClinic} />}
      {selected && (selected.role === "doctor"
        ? <ClinicSchedule key={selected.id} clinic={selected} />
        : <StaffWorkspace key={selected.id} clinic={selected} />)}
    </div>
  );
}

export default function ClinicWorkspace({ initialClinicId, patient }: {
  initialClinicId: number | null;
  patient?: { clinicId: number; patientId: number };
}) {
  if (patient) return <ClinicPatientCard key={`${patient.clinicId}-${patient.patientId}`} {...patient} />;
  return <ClinicList key={initialClinicId} initialClinicId={initialClinicId} />;
}
