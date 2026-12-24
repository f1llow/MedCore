import { useEffect, useRef, useState } from "react";
import api, { getErrorMessage } from "../api/client";

interface Props {
  clinicId: number;
  visitId: number;
  text: string;
  disabled: boolean;
  apply: (draft: string) => void;
}

export default function ReportDraft({ clinicId, visitId, text, disabled, apply }: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (!text.trim() || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post<{ draft: string }>(
        `/clinics/${clinicId}/visits/${visitId}/draft`, { text }, { signal: controller.signal, timeout: 185000 },
      );
      if (data.draft === text.trim()) setError("ИИ предложил оставить текст без изменений.");
      else setDraft(data.draft);
    } catch (reason) {
      if (!controller.signal.aborted) setError(getErrorMessage(reason, "Не удалось подготовить черновик."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="workspace-form">
      {!draft && <button className="workspace-button" type="button" onClick={generate}
        disabled={disabled || busy || !text.trim()}>{busy ? "Подготовка черновика…" : "Отредактировать заключение с ИИ"}</button>}
      {error && <p role="status">{error}</p>}
      {draft && (
        <section className="workspace-panel" aria-label="Черновик ИИ">
          <h3>Черновик ИИ</h3>
          <p className="analysis-text entry-actions">{draft}</p>
          <p className="entry-actions">Сверьте факты, числа и формулировки с исходным текстом.</p>
          <div className="section-actions entry-actions">
            <button className="workspace-button" type="button" disabled={disabled} onClick={() => apply(draft)}>Применить черновик</button>
            <button className="workspace-button" type="button" disabled={disabled} onClick={() => setDraft("")}>Оставить исходный текст</button>
          </div>
        </section>
      )}
    </div>
  );
}
