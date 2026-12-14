import { useCallback, useState, type FormEvent } from "react";
import { getErrorMessage } from "../api/client";
import {
  deleteMedicalRecord,
  getMedicalRecords,
  saveMedicalRecord,
  type MedicalRecord,
} from "../api/medicalRecords";
import { getPatient } from "../api/patients";
import { useRequest } from "../useRequest";

interface Draft {
  id?: number;
  title: string;
  record_type: string;
  description: string;
}

const blankDraft: Draft = { title: "", record_type: "", description: "" };
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });

export default function MedicalRecords({ patientId }: { patientId: number }) {
  const loadPatient = useCallback((signal: AbortSignal) => getPatient(patientId, signal), [patientId]);
  const { result, reload } = useRequest(loadPatient);

  return (
    <>
      <nav className="section-actions record-links" aria-label="Пациент">
        <a href="#/patients">К списку пациентов</a>
        {result.status === "success" && (
          <>
            <a href={`#/patients/${patientId}`}>Хронология пациента</a>
            <a href={`#/consultations?patient=${patientId}`}>Новая ИИ-консультация</a>
          </>
        )}
      </nav>
      <section className="workspace-panel" aria-label="Медзаписи пациента">
        {result.status === "loading" && <p role="status">Загрузка пациента…</p>}
        {result.status === "error" && (
          <div className="section-actions">
            <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить пациента.")}</p>
            <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
          </div>
        )}
        {result.status === "success" && (
          <>
            <h2>{result.data.full_name}</h2>
            <RecordManager patientId={patientId} />
          </>
        )}
      </section>
    </>
  );
}

function RecordManager({ patientId }: { patientId: number }) {
  const loadRecords = useCallback((signal: AbortSignal) => getMedicalRecords(patientId, signal), [patientId]);
  const { result, reload } = useRequest(loadRecords);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const openForm = (record?: MedicalRecord) => {
    setError("");
    setNotice("");
    setDraft(record ? {
      id: record.id,
      title: record.title,
      record_type: record.record_type,
      description: record.description ?? "",
    } : blankDraft);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || busy) return;

    const title = draft.title.trim();
    const recordType = draft.record_type.trim();
    if (!title || !recordType) {
      setError("Укажите название и тип записи.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await saveMedicalRecord(patientId, {
        title,
        record_type: recordType,
        description: draft.description.trim() || null,
      }, draft.id);
      setNotice(draft.id === undefined ? "Медзапись добавлена." : "Медзапись обновлена.");
      setDraft(null);
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось сохранить медзапись."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (record: MedicalRecord) => {
    if (!window.confirm(`Удалить медзапись «${record.title}»?`)) return;

    setBusy(true);
    setError("");
    setNotice("");
    try {
      await deleteMedicalRecord(patientId, record.id);
      setNotice("Медзапись удалена.");
      reload();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось удалить медзапись."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="record-manager">
      {!draft && result.status === "success" && (
        <button type="button" className="workspace-button" disabled={busy} onClick={() => openForm()}>
          Добавить медзапись
        </button>
      )}
      {draft && (
        <form className="workspace-form" aria-label={draft.id === undefined ? "Новая медзапись" : "Редактирование медзаписи"}
          onSubmit={save}>
          <div className="workspace-fields">
            <label>
              Название
              <input autoFocus required maxLength={255} value={draft.title} disabled={busy}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}/>
            </label>
            <label>
              Тип записи
              <input required maxLength={100} value={draft.record_type} disabled={busy}
                onChange={(event) => setDraft({ ...draft, record_type: event.target.value })}/>
            </label>
          </div>
          <label>
            Описание
            <textarea rows={4} value={draft.description} disabled={busy}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}/>
          </label>
          <div className="section-actions">
            <button type="submit" className="workspace-button primary-action" disabled={busy}>Сохранить медзапись</button>
            <button type="button" className="workspace-button" disabled={busy} onClick={() => {
              setDraft(null);
              setError("");
            }}>Отмена</button>
          </div>
        </form>
      )}

      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="workspace-notice" role="status">{notice}</p>}
      {result.status === "loading" && <p role="status">Загрузка медзаписей…</p>}
      {result.status === "error" && (
        <div className="section-actions">
          <p role="alert">{getErrorMessage(result.error, "Не удалось загрузить медзаписи.")}</p>
          <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
        </div>
      )}
      {result.status === "success" && (
        result.data.length === 0 ? <p>У пациента пока нет медзаписей.</p> : (
          <ul className="history-list">
            {result.data.map((record) => (
              <li key={record.id}>
                <details>
                  <summary>
                    <span>{record.title}</span>
                    {record.created_at && (
                      <time dateTime={record.created_at}>{dateFormat.format(new Date(record.created_at))}</time>
                    )}
                  </summary>
                  <p>{record.record_type}</p>
                  {record.description && <p>{record.description}</p>}
                  <div className="section-actions entry-actions">
                    <button type="button" className="workspace-button" disabled={busy || Boolean(draft)}
                      onClick={() => openForm(record)}>Изменить медзапись</button>
                    <button type="button" className="workspace-button destructive-action" disabled={busy || Boolean(draft)}
                      onClick={() => remove(record)}>Удалить медзапись</button>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
