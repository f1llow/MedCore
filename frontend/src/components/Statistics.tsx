import { ClipboardList, Stethoscope, Users } from "lucide-react";
import { getStatistics } from "../api/overview";
import { useRequest } from "../useRequest";

const metrics = [
  { key: "patients", title: "Пациенты", Icon: Users },
  { key: "ai_consultations", title: "ИИ-консультации", Icon: Stethoscope },
  { key: "medical_records", title: "Медицинские записи", Icon: ClipboardList },
] as const;

export default function Statistics({ refreshable = false }: { refreshable?: boolean }) {
  const { result, reload } = useRequest(getStatistics);

  return (
    <section aria-label="Сводка" className="overview">
      {result.status === "loading" && <p role="status">Загрузка статистики…</p>}
      {result.status === "error" && (
        <div className="section-actions">
          <p role="alert">Не удалось загрузить статистику.</p>
          <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
        </div>
      )}
      <dl className="stats">
        {metrics.map(({ key, title, Icon }) => (
          <div className="stat-card" key={key}>
            <Icon aria-hidden="true" />
            <dt>{title}</dt>
            <dd>{result.status === "success" ? result.data[key] : "—"}</dd>
          </div>
        ))}
      </dl>
      {refreshable && result.status === "success" && (
        <button type="button" className="workspace-button" onClick={reload}>Обновить</button>
      )}
    </section>
  );
}
