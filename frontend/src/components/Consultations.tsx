import { useCallback, useState, type FormEvent } from "react";
import { getErrorMessage } from "../api/client";
import { analyzeSymptoms, deleteConsultation, getConsultations } from "../api/overview";
import { getPatients } from "../api/patients";
import { useRequest } from "../useRequest";
import ConsultationAnalysis from "./ConsultationAnalysis";

const pageSize = 20;
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "medium",
  timeStyle: "short",
});

function HistoryPage({ offset, onChange }: { offset: number; onChange: (offset: number) => void }) {
  const load = useCallback((signal: AbortSignal) => getConsultations(offset, pageSize, signal), [offset]);
  const { result, reload } = useRequest(load);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  if (result.status === "loading") {
    return <p role="status">Загрузка консультаций…</p>;
  }

  if (result.status === "error") {
    return (
      <div className="section-actions">
        <p role="alert">Не удалось загрузить консультации.</p>
        <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
      </div>
    );
  }

  const { consultations, total } = result.data;
  const remove = async (id: number) => {
    if (!window.confirm(`Удалить консультацию №${id}?`)) return;

    setDeleting(true);
    setError("");
    setNotice("");
    try {
      await deleteConsultation(id);
      if (consultations.length === 1 && offset > 0) {
        onChange(offset - pageSize);
      } else {
        setNotice("Консультация удалена.");
        reload();
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось удалить консультацию."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p className="workspace-notice" role="status">{notice}</p>}
      {consultations.length > 0 ? (
        <ul className="history-list">
          {consultations.map((entry) => (
            <li key={entry.id}>
              <details>
                <summary>
                  <span>Консультация №{entry.id}</span>
                  <time dateTime={entry.created_at}>{dateFormat.format(new Date(entry.created_at))}</time>
                </summary>
                <p>{entry.patient_id === null ? "Без привязки к пациенту" : "Пациент №" + entry.patient_id}</p>
                <h3>Симптомы</h3>
                <p>{entry.symptoms}</p>
                <h3>Ответ ИИ</h3>
                <p>Информационный ответ. Диагноз определяет врач.</p>
                <ConsultationAnalysis text={entry.analysis} />
                <div className="entry-actions">
                  <button type="button" className="workspace-button destructive-action" disabled={deleting}
                    onClick={() => remove(entry.id)}>Удалить консультацию</button>
                </div>
              </details>
            </li>
          ))}
        </ul>
      ) : <p>{offset === 0 ? "Консультаций пока нет." : "На этой странице больше нет консультаций."}</p>}
      {(offset > 0 || total > pageSize) && (
        <div className="section-actions" aria-label="Страницы истории">
          <button type="button" className="workspace-button" disabled={offset === 0 || deleting}
            onClick={() => onChange(offset - pageSize)}>Назад</button>
          <span>Страница {Math.floor(offset / pageSize) + 1}</span>
          <button type="button" className="workspace-button" disabled={offset + pageSize >= total || deleting}
            onClick={() => onChange(offset + pageSize)}>Далее</button>
        </div>
      )}
    </>
  );
}

function ConsultationForm({ initialPatientId, onSaved }: { initialPatientId: string; onSaved: () => void }) {
  const { result: patientList, reload: reloadPatients } = useRequest(getPatients);
  const [patientId, setPatientId] = useState(initialPatientId);
  const [symptoms, setSymptoms] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const patients = patientList.status === "success" ? patientList.data : [];
  const selectedPatient = patients.find((patient) => String(patient.id) === patientId);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const description = symptoms.trim();
    const length = [...description].length;
    if (length < 5 || length > 5000) {
      setError("Введите от 5 до 5000 символов в описании симптомов.");
      return;
    }
    if (patientId && !selectedPatient) {
      setError("Выберите доступного пациента или продолжите без привязки.");
      return;
    }

    setPending(true);
    setError("");
    setAnalysis("");
    try {
      const result = await analyzeSymptoms(description, selectedPatient?.id ?? null);
      setAnalysis(result);
      setSymptoms("");
      onSaved();
    } catch (requestError) {
      setError(getErrorMessage(requestError, "Не удалось получить ответ ИИ."));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="workspace-panel" aria-labelledby="consultation-title">
      <h2 id="consultation-title">Новая ИИ-консультация</h2>
      <form className="workspace-form" onSubmit={submit}>
        <label>
          Пациент
          <select value={patientId} disabled={pending} onChange={(event) => {
            setPatientId(event.target.value);
            setError("");
          }}>
            <option value="">Без привязки к пациенту</option>
            {patientId && !selectedPatient && (
              <option value={patientId}>
                {patientList.status === "loading" ? "Загрузка пациента…" : "Пациент недоступен"}
              </option>
            )}
            {patients.map((patient) => (
              <option key={patient.id} value={patient.id}>{patient.full_name} · ID {patient.id}</option>
            ))}
          </select>
        </label>
        {patientList.status === "error" && (
          <div className="section-actions">
            <p role="alert">Не удалось загрузить список пациентов.</p>
            <button type="button" className="workspace-button" onClick={reloadPatients}>Повторить</button>
          </div>
        )}
        <label>
          Симптомы
          <textarea required rows={5} value={symptoms} disabled={pending} aria-describedby="analysis-purpose"
            onChange={(event) => setSymptoms(event.target.value)} />
        </label>
        <p id="analysis-purpose">От 5 до 5000 символов. Ответ ИИ носит информационный характер. Диагноз определяет врач.</p>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <div className="section-actions">
          <button type="submit" className="workspace-button primary-action"
            disabled={pending || Boolean(patientId && patientList.status === "loading")}>
            Получить ИИ-анализ
          </button>
          {pending && <p role="status">Идёт анализ симптомов…</p>}
        </div>
      </form>
      {analysis && (
        <section className="analysis-result" aria-label="Результат консультации">
          <h3>Результат консультации</h3>
          <p className="workspace-notice" role="status">Консультация сохранена в истории.</p>
          <ConsultationAnalysis text={analysis} />
        </section>
      )}
    </section>
  );
}

export default function Consultations({ initialPatientId = "" }: { initialPatientId?: string }) {
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <ConsultationForm initialPatientId={initialPatientId} onSaved={() => {
        setOffset(0);
        setRefresh((current) => current + 1);
      }} />
      <section className="workspace-panel" aria-label="История консультаций">
        <h2>История консультаций</h2>
        <HistoryPage key={`${offset}-${refresh}`} offset={offset} onChange={setOffset} />
      </section>
    </>
  );
}
