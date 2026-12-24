import { useCallback, useState, type FormEvent } from "react";
import { Download, Files, Search } from "lucide-react";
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

function Library({ path }: { path: string }) {
  const load = useCallback(async (signal: AbortSignal) => (await api.get<FileInfo[]>(path, { signal })).data, [path]);
  const { result, reload } = useRequest(load);
  const [page, setPage] = useState<Selection>();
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
              <button className="workspace-button" onClick={() => setPage({ ...source, id: source.document_id })}>
                {source.name} · Стр. {source.number}
              </button>
              <p>{source.excerpt}</p>
            </div>
          ))}
          {page && selected && (
            <section className="document-preview" aria-label="Текст документа">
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
