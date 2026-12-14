import { useEffect, useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import {
  createPatient,
  deletePatient,
  getPatients,
  updatePatient,
  type Patient,
} from "../api/patients";
import "./Patients.css";

interface PatientDraft {
  id?: number;
  fullName: string;
  birthDate: string;
  gender: string;
}

const newPatient: PatientDraft = { fullName: "", birthDate: "", gender: "male" };
const birthDateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

function Patients() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState<PatientDraft | null>(null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [nameError, setNameError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    getPatients(signal)
      .then((data) => {
        if (!signal.aborted) setPatients(data);
      })
      .catch(() => {
        if (!signal.aborted) setLoadError(true);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [loadAttempt]);

  const openForm = (patient?: Patient) => {
    setError("");
    setNameError("");
    setNotice("");
    setDraft(patient ? {
      id: patient.id,
      fullName: patient.full_name,
      birthDate: patient.birth_date ?? "",
      gender: patient.gender ?? "",
    } : newPatient);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || saving || deleting) return;

    const fullName = draft.fullName.trim();
    if (!/\p{L}/u.test(fullName) || fullName.length > 255) {
      setNameError("Введите ФИО длиной до 255 символов. В нём должна быть хотя бы одна буква.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    const payload = {
      full_name: fullName,
      birth_date: draft.birthDate || null,
      gender: draft.gender || null,
    };

    try {
      if (draft.id === undefined) {
        const patient = await createPatient(payload);
        setPatients((current) => [...current, patient]);
        setNotice("Пациент добавлен.");
      } else {
        const patient = await updatePatient(draft.id, payload);
        setPatients((current) => current.map((entry) => entry.id === patient.id ? patient : entry));
        setNotice("Изменения сохранены.");
      }
      setDraft(null);
    } catch (err) {
      const detail = isAxiosError<{ detail?: string }>(err) ? err.response?.data?.detail : undefined;
      setError(typeof detail === "string" ? detail : "Не удалось сохранить данные пациента.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (patient: Patient) => {
    if (!window.confirm(`Удалить пациента «${patient.full_name}»?`)) return;

    setDeleting(true);
    setError("");
    setNotice("");

    try {
      await deletePatient(patient.id);
      setPatients((current) => current.filter(({ id }) => id !== patient.id));
      setNotice("Пациент удалён.");
    } catch (err) {
      const detail = isAxiosError<{ detail?: string }>(err) ? err.response?.data?.detail : undefined;
      setError(typeof detail === "string" ? detail : "Не удалось удалить пациента.");
    } finally {
      setDeleting(false);
    }
  };

  const query = search.trim().toLowerCase();
  const filteredPatients = patients.filter((patient) =>
    patient.full_name.toLowerCase().includes(query)
  );
  const busy = saving || deleting;
  const today = new Date();
  const maxBirthDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  return (
    <section className="patients" aria-label="Пациенты">
      <div className="patients-heading">
        <div>
          {!loading && !loadError && <p>Всего зарегистрировано: {patients.length}</p>}
        </div>

        <button type="button" className="patient-primary" disabled={busy || loading || loadError || Boolean(draft)}
          onClick={() => openForm()}>
          <Plus size={18} aria-hidden="true" />
          Добавить пациента
        </button>
      </div>

      <div className="patient-search">
        <Search size={20} aria-hidden="true" />
        <input
          type="search"
          aria-label="Поиск по ФИО"
          placeholder="Поиск по ФИО"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {draft && (
        <form key={draft.id ?? "new"} className="patient-form" onSubmit={handleSave}>
          <h3>{draft.id === undefined ? "Новый пациент" : "Редактирование пациента"}</h3>
          <div className="patient-fields">
            <label>
              ФИО
              <input
                autoFocus
                value={draft.fullName}
                onChange={(event) => {
                  setDraft({ ...draft, fullName: event.target.value });
                  setNameError("");
                }}
                required
                maxLength={255}
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? "patient-name-error" : undefined}
              />
            </label>
            <label>
              Дата рождения
              <input
                type="date"
                value={draft.birthDate}
                onChange={(event) => setDraft({ ...draft, birthDate: event.target.value })}
                required={draft.id === undefined}
                max={maxBirthDate}
              />
            </label>
            <label>
              Пол
              <select value={draft.gender} onChange={(event) => setDraft({ ...draft, gender: event.target.value })}>
                <option value="">Не указан</option>
                <option value="male">Мужской</option>
                <option value="female">Женский</option>
                {draft.gender && !["male", "female"].includes(draft.gender) && (
                  <option value={draft.gender}>{draft.gender}</option>
                )}
              </select>
            </label>
          </div>
          {nameError && <p className="patient-error" id="patient-name-error" role="alert">{nameError}</p>}
          <div className="patient-actions">
            <button type="submit" className="patient-primary" disabled={busy}>
              {saving ? "Сохранение…" : "Сохранить"}
            </button>
            <button type="button" disabled={busy} onClick={() => {
              setDraft(null);
              setError("");
            }}>
              Отмена
            </button>
          </div>
        </form>
      )}

      {error && <p className="patient-error" role="alert">{error}</p>}
      <p className={notice ? "patient-notice" : undefined} role="status">{notice}</p>

      {loading && <p className="patient-empty" role="status">Загрузка пациентов…</p>}
      {loadError && (
        <div className="patient-empty">
          <p role="alert">Не удалось загрузить пациентов.</p>
          <button type="button" onClick={() => {
            setLoadError(false);
            setLoading(true);
            setLoadAttempt((attempt) => attempt + 1);
          }}>
            Повторить загрузку
          </button>
        </div>
      )}
      {!loading && !loadError && (
        filteredPatients.length === 0 ? (
          <p className="patient-empty" role="status">
            {query ? "Пациенты не найдены." : "Пациентов пока нет."}
          </p>
        ) : (
          <div className="patients-table">
            <table role="table" aria-label="Список пациентов">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col">ФИО</th>
                  <th scope="col">Дата рождения</th>
                  <th scope="col">Пол</th>
                  <th scope="col">Действия</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {filteredPatients.map((patient) => (
                  <tr role="row" key={patient.id}>
                    <th scope="row">
                      <a className="patient-name" href={`#/patients/${patient.id}`}>{patient.full_name}</a>
                      <span className="patient-id">ID {patient.id}</span>
                    </th>
                    <td role="cell">
                      <span className="patient-mobile-label" aria-hidden="true">Дата рождения</span>
                      {patient.birth_date ? (
                        <time dateTime={patient.birth_date}>{birthDateFormat.format(new Date(patient.birth_date))}</time>
                      ) : "Не указана"}
                    </td>
                    <td role="cell">
                      <span className="patient-mobile-label" aria-hidden="true">Пол</span>
                      {patient.gender === "male" ? "Мужской" : patient.gender === "female" ? "Женский" : patient.gender || "Не указан"}
                    </td>
                    <td role="cell">
                      <div className="patient-actions">
                        <a className="workspace-button" href={`#/patients/${patient.id}/records`}>
                          Медзаписи
                        </a>
                        <button type="button" disabled={busy || Boolean(draft)} onClick={() => openForm(patient)}>
                          <Pencil size={16} aria-hidden="true" /> Изменить
                        </button>
                        <button type="button" className="patient-delete" disabled={busy || Boolean(draft)}
                          onClick={() => handleDelete(patient)}>
                          <Trash2 size={16} aria-hidden="true" /> Удалить
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}

export default Patients;
