import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { Activity, Contact, Moon, Sun, HeartPulse, Building2, CalendarDays, ClipboardList, LayoutDashboard, LogOut, Settings, Users } from "lucide-react";
import { getProfile, type UserProfile } from "./api/auth";
import { getAccessToken, setAccessToken, subscribeToSession } from "./api/session";
import Consultations from "./components/Consultations";
import Appointments from "./components/Appointments";
import Login from "./components/Login";
import MedicalRecords from "./components/MedicalRecords";
import Patients from "./components/Patients";
import PatientTimeline from "./components/PatientTimeline";
import TwoFactor from "./components/TwoFactor";
import Reminders from "./components/Reminders";
import WeekOverview from "./components/WeekOverview";
import Statistics from "./components/Statistics";
import { useRequest } from "./useRequest";
import { demoToken, isDemo } from "./demoMode";
import "./App.css";

const ClinicWorkspace = import.meta.env.MODE === "demo" ? null : lazy(() => import("./components/ClinicWorkspace"));

const Portal = import.meta.env.MODE === "demo" ? null : lazy(() => import("./components/Portal"));

const sections = [
  { path: "#/", title: "Главная", Icon: LayoutDashboard },
  { path: "#/patients", title: "Пациенты", Icon: Users },
  { path: "#/clinic", title: "Клиника", Icon: Building2 },
  { path: "#/portal", title: "Кабинет пациента", Icon: Contact },
  { path: "#/appointments", title: "Приёмы", Icon: CalendarDays },
  { path: "#/consultations", title: "Консультации", Icon: ClipboardList },
  { path: "#/statistics", title: "Статистика", Icon: Activity },
  { path: "#/settings", title: "Настройки", Icon: Settings },
] as const;
const availableSections = import.meta.env.MODE === "demo" ? sections.filter(({ path }) => path !== "#/clinic" && path !== "#/portal") : sections;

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
  const [dark, setDark] = useState(() => localStorage.getItem("medcore-theme") === "dark");
  const themeLabel = dark ? "Светлая тема" : "Тёмная тема";
  const hash = useSyncExternalStore(subscribeToLocation, getLocation);
  const [route, query] = hash.split("?", 2);
  const patientRoute = /^#\/patients\/([1-9]\d*)(\/records)?$/.exec(route);
  const requestedPatient = patientRoute ? Number(patientRoute[1]) : null;
  const patientId = Number.isSafeInteger(requestedPatient) ? requestedPatient : null;
  const showRecords = Boolean(patientRoute?.[2]);
  const clinicRoute = ClinicWorkspace ? /^#\/clinic\/([1-9]\d*)\/patients\/([1-9]\d*)$/.exec(route) : null;
  const clinicId = Number(clinicRoute?.[1]);
  const clinicPatientId = Number(clinicRoute?.[2]);
  const clinicPatient = Number.isSafeInteger(clinicId) && Number.isSafeInteger(clinicPatientId)
    ? { clinicId, patientId: clinicPatientId }
    : undefined;
  const sectionPath = clinicPatient ? "#/clinic" : patientId === null ? route : "#/patients";
  const section = availableSections.find(({ path }) => path === sectionPath) ?? sections[0];
  const { path } = section;
  const params = new URLSearchParams(query);
  const initialPatientId = params.get("patient") ?? "";
  const requestedClinic = Number(params.get("clinic"));
  const initialClinicId = Number.isSafeInteger(requestedClinic) && requestedClinic > 0 ? requestedClinic : null;
  const title = clinicPatient ? "Карта пациента клиники" : patientId === null
    ? section.title : showRecords ? "Медицинские записи" : "Карточка пациента";

  return (
    <div className="app" data-theme={dark ? "dark" : "light"}>
      <aside className="sidebar">
        <a className="brand" href="#/"><HeartPulse aria-hidden="true" />MedCore</a>
        <nav aria-label="Разделы MedCore">
          {availableSections.map(({ path: target, title, Icon }) => (
            <a key={target} href={target} aria-current={path === target ? "page" : undefined}>
              <Icon aria-hidden="true" /> {title}
            </a>
          ))}
        </nav>
        <a className="account" href="#/settings">
          <strong>{(profile.full_name || profile.email).slice(0, 1).toUpperCase()}</strong>
          <span>{profile.full_name || profile.email}</span>
        </a>
      </aside>

      <main className="main">
        {isDemo && <p className="demo-notice">Демо на синтетических данных. Изменения хранятся в этом браузере, ответ ИИ — пример.</p>}
        <header className="workspace-header">
          <h1>{title}</h1>
          <div className="section-actions">
            <Reminders />
            <button type="button" className="workspace-button" title={themeLabel} aria-label={themeLabel} onClick={() => {
              localStorage.setItem("medcore-theme", dark ? "light" : "dark");
              setDark(!dark);
            }}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button type="button" className="workspace-button" onClick={logout}>
              <LogOut size={18} aria-hidden="true" /> Выйти
            </button>
          </div>
        </header>

        {path === "#/" && (
          <>
            <Statistics key="home" />
            <WeekOverview />
            <nav className="workspace-panel section-actions" aria-label="Быстрые ссылки">
              <a href="#/patients">Список пациентов</a>
              <a href="#/consultations">История консультаций</a>
            </nav>
          </>
        )}
        {path === "#/patients" && patientId === null && <Patients />}
        {patientId !== null && (showRecords
          ? <MedicalRecords key={patientId} patientId={patientId} />
          : <PatientTimeline key={patientId} patientId={patientId} />)}
        {path === "#/appointments" && <Appointments key={initialPatientId} initialPatientId={initialPatientId} />}
        {Portal && path === "#/portal" && (
          <Suspense fallback={<p role="status">Загрузка кабинета…</p>}><Portal /></Suspense>
        )}
        {ClinicWorkspace && path === "#/clinic" && (
          <Suspense fallback={<p role="status">Загрузка рабочего пространства…</p>}>
            <ClinicWorkspace initialClinicId={initialClinicId} patient={clinicPatient} />
          </Suspense>
        )}
        {path === "#/consultations" && <Consultations key={initialPatientId} initialPatientId={initialPatientId} />}
        {path === "#/statistics" && <><Statistics key="statistics" refreshable /><WeekOverview /></>}
        {path === "#/settings" && (
          <section className="workspace-panel" aria-label="Профиль">
            <h2>Профиль</h2>
            <dl className="profile-details">
              {profile.full_name && <div><dt>Имя</dt><dd>{profile.full_name}</dd></div>}
              <div><dt>Email</dt><dd>{profile.email}</dd></div>
            </dl>
            {!isDemo && <TwoFactor enabled={profile.two_factor} />}
            {import.meta.env.MODE === "demo" && (
              <button type="button" className="workspace-button entry-actions" onClick={async () => {
                const { resetDemoData } = await import("./api/demo");
                resetDemoData();
                window.location.hash = "#/patients";
                window.location.reload();
              }}>Сбросить демоданные</button>
            )}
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
  if (token) return <Session key={token} />;
  if (isDemo) return (
    <main className="login-page">
      <div className="login-card">
        <h1>MedCore</h1>
        <p>Интерактивное демо на синтетических данных</p>
        <button type="button" className="workspace-button primary-action" onClick={() => setAccessToken(demoToken)}>
          Открыть демо
        </button>
      </div>
    </main>
  );
  return <Login />;
}
