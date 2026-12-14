import { useSyncExternalStore } from "react";
import { Activity, ClipboardList, LayoutDashboard, LogOut, Settings, Users } from "lucide-react";
import { getProfile, type UserProfile } from "./api/auth";
import { getAccessToken, setAccessToken, subscribeToSession } from "./api/session";
import Consultations from "./components/Consultations";
import Login from "./components/Login";
import MedicalRecords from "./components/MedicalRecords";
import Patients from "./components/Patients";
import Statistics from "./components/Statistics";
import { useRequest } from "./useRequest";
import "./App.css";

const sections = [
  { path: "#/", title: "Главная", Icon: LayoutDashboard },
  { path: "#/patients", title: "Пациенты", Icon: Users },
  { path: "#/consultations", title: "Консультации", Icon: ClipboardList },
  { path: "#/statistics", title: "Статистика", Icon: Activity },
  { path: "#/settings", title: "Настройки", Icon: Settings },
] as const;

function subscribeToLocation(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function getLocation() {
  return window.location.hash;
}

function logout() {
  setAccessToken(null);
}

function Workspace({ profile }: { profile: UserProfile }) {
  const hash = useSyncExternalStore(subscribeToLocation, getLocation);
  const [route, query] = hash.split("?", 2);
  const recordsRoute = /^#\/patients\/([1-9]\d*)\/records$/.exec(route);
  const patientId = recordsRoute ? Number(recordsRoute[1]) : null;
  const recordsPatient = patientId !== null && Number.isSafeInteger(patientId) ? patientId : null;
  const sectionPath = recordsPatient === null ? route : "#/patients";
  const section = sections.find(({ path }) => path === sectionPath) ?? sections[0];
  const { path } = section;
  const initialPatientId = new URLSearchParams(query).get("patient") ?? "";

  return (
    <div className="app">
      <aside className="sidebar">
        <a className="brand" href="#/">MedCore</a>
        <nav aria-label="Разделы MedCore">
          {sections.map(({ path: target, title, Icon }) => (
            <a key={target} href={target} aria-current={path === target ? "page" : undefined}>
              <Icon aria-hidden="true" /> {title}
            </a>
          ))}
        </nav>
      </aside>

      <main className="main">
        <header className="workspace-header">
          <h1>{recordsPatient === null ? section.title : "Медицинские записи"}</h1>
          <button type="button" className="workspace-button" onClick={logout}>
            <LogOut size={18} aria-hidden="true" /> Выйти
          </button>
        </header>

        {path === "#/" && (
          <>
            <Statistics key="home" />
            <nav className="workspace-panel section-actions" aria-label="Быстрые ссылки">
              <a href="#/patients">Список пациентов</a>
              <a href="#/consultations">История консультаций</a>
            </nav>
          </>
        )}
        {path === "#/patients" && (recordsPatient === null ? <Patients /> : (
          <MedicalRecords key={recordsPatient} patientId={recordsPatient} />
        ))}
        {path === "#/consultations" && <Consultations key={initialPatientId} initialPatientId={initialPatientId} />}
        {path === "#/statistics" && <Statistics key="statistics" refreshable />}
        {path === "#/settings" && (
          <section className="workspace-panel" aria-label="Профиль">
            <h2>Профиль</h2>
            <dl className="profile-details">
              {profile.full_name && <div><dt>Имя</dt><dd>{profile.full_name}</dd></div>}
              <div><dt>Email</dt><dd>{profile.email}</dd></div>
            </dl>
          </section>
        )}
      </main>
    </div>
  );
}

function Session() {
  const { result, reload } = useRequest(getProfile);

  if (result.status === "success") return <Workspace profile={result.data} />;
  return (
    <main className="login-page">
      <div className="login-card">
        <h1>MedCore</h1>
        {result.status === "loading" ? <p role="status">Проверяем сессию…</p> : (
          <>
            <p role="alert">Не удалось проверить сессию.</p>
            <button type="button" className="workspace-button" onClick={reload}>Повторить</button>
          </>
        )}
        <button type="button" className="workspace-button" onClick={logout}>Выйти</button>
      </div>
    </main>
  );
}

export default function App() {
  const token = useSyncExternalStore(subscribeToSession, getAccessToken);
  return token ? <Session key={token} /> : <Login />;
}
