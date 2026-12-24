import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Download, Files, Search, Send } from "lucide-react";
import api, { getErrorMessage } from "../api/client";
import { useRequest } from "../useRequest";

interface FileInfo { id: number; name: string; pages: number; created_at: string }
interface Source { document_id: number; name: string; number: number; excerpt: string }
type Selection = { id: number; name: string; number: number };

function PageText({ path, page }: { path: string; page: Selection }) {
  const load = useCallback(async (signal: AbortSignal) => {
    return (await api.get<{ text: string }>(path + "/" + page.id + "/pages/" + page.number, { signal })).data;
  }, [path, page]);
  const { result, reload } = useRequest(load);
  if (result.status === "loading") return <p role="status">Загрузка страницы…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить страницу повторно</button>;
  return <p className="analysis-text">{result.data.text || "Текст на этой странице не найден."}</p>;
}

interface Turn {
  id: number;
  question: string;
  answer: string;
  sources: Source[];
}

function DocumentChat({ path, openSource }: { path: string; openSource: (source: Source) => void }) {
  const load = useCallback(async (signal: AbortSignal) => (await api.get<Turn[]>(path, { signal })).data, [path]);
  const { result, reload } = useRequest(load);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [result]);

  async function update(clear: boolean) {
    if (busy || (!clear && !question.trim())) return;
    if (clear && !window.confirm("Удалить всю вашу переписку по этой карте?")) return;
    setBusy(true);
    setError("");
    try {
      if (clear) await api.delete(path);
      else await api.post(path, { query: question.trim() });
      setQuestion("");
      reload();
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось обновить переписку."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Чат по документам" className="document-chat">
      <div className="section-actions">
        <h3>Чат по документам</h3>
        <button className="workspace-button" disabled={busy} onClick={reload}>Обновить историю</button>
        {result.status === "success" && result.data.length > 0 &&
          <button className="workspace-button destructive-action" disabled={busy} onClick={() => update(true)}>Очистить чат</button>}
      </div>
      <small>Личная переписка по этой карте. Сверяйте ответы ИИ с указанными страницами.</small>
      {result.status === "loading" && <p role="status">Загрузка переписки…</p>}
      {result.status === "error" && <p role="alert">Не удалось загрузить переписку.</p>}
      {result.status === "success" && (
        <div className="document-thread" role="log" ref={thread}>
          {result.data.map(turn => (
            <article key={turn.id}>
              <p className="document-question">{turn.question}</p>
              <p className="analysis-text">{turn.answer}</p>
              <div className="section-actions entry-actions">
                {turn.sources.map((source, index) => (
                  <button key={index} className="workspace-button" onClick={() => openSource(source)}>
                    [{index + 1}] {source.name} · Стр. {source.number}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
      <form className="workspace-form entry-actions" onSubmit={event => {
        event.preventDefault();
        update(false);
      }}>
        <label>Вопрос по документам
          <textarea rows={2} required maxLength={500} disabled={busy} value={question}
            onChange={event => setQuestion(event.target.value)} placeholder="Например, когда назначена повторная встреча?" />
        </label>
        <button className="workspace-button primary-action" disabled={busy || !question.trim() || result.status !== "success"}>
          <Send size={16} /> {busy ? "Подождите…" : "Задать вопрос"}
        </button>
        {error && <p role="alert" className="workspace-error">{error}</p>}
      </form>
    </section>
  );
}

function Library({ path }: { path: string }) {
  const load = useCallback(async (signal: AbortSignal) => (await api.get<FileInfo[]>(path, { signal })).data, [path]);
  const { result, reload } = useRequest(load);
  const [page, setPage] = useState<Selection>();
  const preview = useRef<HTMLElement>(null);
  function openSource(source: Source) {
    setPage({ id: source.document_id, number: source.number, name: source.name });
    requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "nearest" }));
  }
  const [matches, setMatches] = useState<Source[]>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(label);
    try {
      await action();
    } catch (reason) {
      setError(getErrorMessage(reason, "Не удалось выполнить запрос. Проверьте подключение и повторите."));
    } finally {
      setBusy("");
    }
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Выберите непустой файл размером до 10 МБ.");
      return;
    }
    run("Распознаём документ…", async () => {
      const response = await api.post<{ id: number }>(path, data, { headers: { "Content-Type": "multipart/form-data" } });
      setPage({ id: response.data.id, number: 1, name: file.name });
      setMatches(undefined);
      reload();
    });
  }

  function download(file: FileInfo) {
    run("Скачивание…", async () => {
      const response = await api.get<Blob>(path + "/" + file.id + "/download", { responseType: "blob" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(response.data);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("query")).trim();
    if (!query) return;
    run("Ищем по страницам…", async () => {
      setMatches((await api.post<Source[]>(path + "/search", { query })).data);
      setPage(undefined);
    });
  }

  if (result.status === "loading") return <p role="status">Загрузка документов…</p>;
  if (result.status === "error") return <button className="workspace-button" onClick={reload}>Загрузить список повторно</button>;
  const files = result.data;
  const selected = files.find(file => file.id === page?.id);
  return (
    <div className="document-library">
      <form className="workspace-form" onSubmit={upload}>
        <label>Файл для пациента и назначенных врачей
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" name="file" required disabled={!!busy} />
        </label>
        <div className="section-actions">
          <button className="workspace-button primary-action" disabled={!!busy}>Загрузить документ</button>
          <small>PDF до 10 страниц, PNG, JPEG или TXT · до 10 МБ</small>
        </div>
      </form>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert" className="workspace-error">{error}</p>}
      {files.length > 0 && (
        <>
          <ul className="history-list">
            {files.map(file => (
              <li className="section-actions" key={file.id}>
                <button className="workspace-button" onClick={() => setPage({ ...file, number: 1 })}>{file.name}</button>
                <small>{new Date(file.created_at).toLocaleDateString("ru")} · Страниц {file.pages}</small>
                <button className="workspace-button" disabled={!!busy} onClick={() => download(file)}>
                  <Download size={16} /> Скачать
                </button>
              </li>
            ))}
          </ul>
          <form className="workspace-form" onSubmit={search}>
            <label>Поиск по документам
              <input type="search" name="query" required maxLength={500} disabled={!!busy} onChange={() => setMatches(undefined)} />
            </label>
            <button className="workspace-button" disabled={!!busy}><Search size={16} /> Найти</button>
          </form>
          {matches?.length === 0 && <p>Совпадений нет.</p>}
          {matches?.map(source => (
            <div key={source.document_id + "-" + source.number}>
              <button className="workspace-button" onClick={() => openSource(source)}>
                {source.name} · Стр. {source.number}
              </button>
              <p>{source.excerpt}</p>
            </div>
          ))}
          <DocumentChat path={path + "/chat"} openSource={openSource} />
          {page && selected && (
            <section ref={preview} className="document-preview" aria-label="Текст документа">
              <div className="section-actions">
                <h3>{page.name} · Стр. {page.number} из {selected.pages}</h3>
                {page.number > 1 && <button className="workspace-button" onClick={() => setPage({ ...page, number: page.number - 1 })}>Назад</button>}
                {page.number < selected.pages && <button className="workspace-button" onClick={() => setPage({ ...page, number: page.number + 1 })}>Далее</button>}
                <button className="workspace-button" onClick={() => setPage(undefined)}>Закрыть</button>
              </div>
              <PageText key={page.id + "-" + page.number} path={path} page={page} />
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function Documents({ patientId }: { patientId: number }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="workspace-panel clinic-disclosure documents" onToggle={event => {
      if (event.currentTarget.open) setOpened(true);
    }}>
      <summary><Files size={18} /> Документы пациента</summary>
      {opened && <Library path={"/cards/" + patientId + "/documents"} />}
    </details>
  );
}
