import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { dateAt, mondayOf } from "../calendarDates";
import { demoToken } from "../demoMode";
import type { Appointment, AppointmentFields } from "./appointments";
import type { MedicalRecord, RecordFields } from "./medicalRecords";
import type { Consultation } from "./overview";
import type { Patient, PatientCreate } from "./patients";
import type { TimelineEvent } from "./timeline";

interface DemoRecord extends MedicalRecord { patient_id: number }

interface DemoData {
  nextId: number;
  patients: Patient[];
  records: DemoRecord[];
  consultations: Consultation[];
  appointments: Appointment[];
}

const storageKey = "medcore-public-demo-v1";
const analysis = `1. ОСНОВНЫЕ ЖАЛОБЫ
Это синтетический пример ответа в интерактивном демо.
2. ВОЗМОЖНЫЕ ПРИЧИНЫ
В деморежиме анализ введённых данных не выполняется.
3. УТОЧНЯЮЩИЕ ВОПРОСЫ
Когда появилась жалоба? Как она менялась со временем?
4. РЕКОМЕНДУЕМЫЙ СПЕЦИАЛИСТ
Этот раздел показывает структуру ответа.
5. ТРЕВОЖНЫЕ ПРИЗНАКИ
Деморежим не оценивает симптомы.
6. ОБЩИЕ РЕКОМЕНДАЦИИ
Запустите локальный MedCore, чтобы попробовать настоящий ответ Ollama.`;

function demoData(): DemoData {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return JSON.parse(saved) as DemoData;
    } catch {
      resetDemoData();
    }
  }

  const today = new Date();
  const monday = mondayOf(today);
  const appointments: Appointment[] = [];
  for (const [day, count] of [2, 3, 1, 3, 2, 1, 1, 2].entries()) {
    for (let index = 0; index < count; index++) {
      const start = dateAt(monday, day, 10 + index * 2);
      const end = new Date(start.getTime() + 30 * 60_000);
      appointments.push({
        id: 6 + appointments.length,
        patient_id: 1 + (day + index) % 3,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        status: end < today ? "completed" : "scheduled",
        note: "Демонстрационный визит",
      });
    }
  }
  const now = today.toISOString();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60_000).toISOString();
  const data: DemoData = {
    nextId: 6 + appointments.length,
    patients: [
      { id: 1, full_name: "Анна Волкова", birth_date: "1994-04-17", gender: "female", created_at: yesterday },
      { id: 2, full_name: "Михаил Лебедев", birth_date: "1987-09-04", gender: "male", created_at: yesterday },
      { id: 3, full_name: "Елена Орлова", birth_date: "1999-02-23", gender: "female", created_at: yesterday },
    ],
    records: [
      { id: 4, patient_id: 1, title: "Первичный приём", record_type: "Осмотр", description: "Демонстрационная запись пациента.", created_at: yesterday },
    ],
    consultations: [
      { id: 5, patient_id: 1, symptoms: "Синтетический пример жалобы.", analysis, created_at: now },
    ],
    appointments,
  };
  localStorage.setItem(storageKey, JSON.stringify(data));
  return data;
}

export function resetDemoData() {
  localStorage.removeItem(storageKey);
}

const time = (date: string | null) => date ? new Date(date).getTime() : -Infinity;

function timeline(data: DemoData, patient: number, kind?: string) {
  const events: TimelineEvent[] = [
    ...data.records.filter((row) => row.patient_id === patient).map((row): TimelineEvent => ({
      id: row.id, kind: "record", occurred_at: row.created_at, title: row.title,
      description: row.description, detail: row.record_type, appointment_status: null, ends_at: null,
    })),
    ...data.consultations.filter((row) => row.patient_id === patient).map((row): TimelineEvent => ({
      id: row.id, kind: "consultation", occurred_at: row.created_at, title: "ИИ-консультация",
      description: row.symptoms, detail: row.analysis, appointment_status: null, ends_at: null,
    })),
    ...data.appointments.filter((row) => row.patient_id === patient).map((row): TimelineEvent => ({
      id: row.id, kind: "appointment", occurred_at: row.starts_at, title: "Приём",
      description: row.note, detail: null, appointment_status: row.status, ends_at: row.ends_at,
    })),
  ];
  return events.filter((event) => !kind || event.kind === kind).sort((a, b) =>
    (time(b.occurred_at) - time(a.occurred_at)) || a.kind.localeCompare(b.kind) || b.id - a.id
  );
}

export async function demoRequest(request: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const data = demoData();
  const method = request.method?.toUpperCase() ?? "GET";
  const path = (request.url ?? "").replace(/\/$/, "");
  const params = request.params as Record<string, string | number | undefined> | undefined;
  const body: unknown = typeof request.data === "string" ? JSON.parse(request.data) : request.data;
  const now = new Date().toISOString();
  const reply = (value: unknown, status = 200): AxiosResponse => ({ config: request, data: value, status, statusText: "", headers: {} });
  const reject = (status: number, detail: string): never => {
    throw new AxiosError(detail, status === 401 ? "ERR_BAD_REQUEST" : undefined, request, undefined, reply({ detail }, status));
  };
  const save = (value: unknown, status = 200) => {
    localStorage.setItem(storageKey, JSON.stringify(data));
    return reply(value, status);
  };

  if (request.headers.get("Authorization") !== `Bearer ${demoToken}`) return reject(401, "Откройте демо снова.");

  if (path === "/auth/me" && method === "GET") return reply({ email: "demo.medcore@example.com", full_name: "Демо MedCore" });
  if (path === "/statistics/summary" && method === "GET") return reply({
    patients: data.patients.length, medical_records: data.records.length, ai_consultations: data.consultations.length,
  });
  if (path === "/patients") {
    if (method === "GET") return reply(data.patients);
    if (method === "POST") {
      const row = { ...body as PatientCreate, id: data.nextId++, created_at: now };
      data.patients.push(row);
      return save(row, 201);
    }
  }
  const patientPath = /^\/patients\/(\d+)(?:\/(timeline|records)(?:\/(\d+))?)?$/.exec(path);
  if (patientPath) {
    const [, patientId, subpath, recordId] = patientPath;
    const patient = data.patients.find(({ id }) => id === Number(patientId));
    if (!patient) return reject(404, "Пациент не найден.");

    if (!subpath) {
      if (method === "GET") return reply(patient);
      if (method === "PUT") return save(Object.assign(patient, body as PatientCreate));
      if (method === "DELETE") {
        if ([...data.records, ...data.consultations, ...data.appointments].some(({ patient_id }) => patient_id === patient.id)) {
          return reject(409, "У пациента есть связанные медзаписи, консультации или приёмы. Удаление невозможно.");
        }
        data.patients = data.patients.filter(({ id }) => id !== patient.id);
        return save(null, 204);
      }
    }
    if (subpath === "timeline" && method === "GET") {
      const events = timeline(data, patient.id, String(params?.kind ?? ""));
      const offset = Number(params?.offset ?? 0);
      return reply({ events: events.slice(offset, offset + Number(params?.limit ?? 20)), total: events.length });
    }
    if (subpath === "records") {
      const records = data.records.filter(({ patient_id }) => patient_id === patient.id);
      if (!recordId && method === "GET") return reply(records.reverse());
      if (!recordId && method === "POST") {
        const row = { ...body as RecordFields, id: data.nextId++, patient_id: patient.id, created_at: now };
        data.records.push(row);
        return save(row, 201);
      }
      const record = records.find(({ id }) => id === Number(recordId));
      if (!record) return reject(404, "Запись не найдена.");
      if (method === "PUT") return save(Object.assign(record, body as RecordFields));
      if (method === "DELETE") {
        data.records = data.records.filter(({ id }) => id !== record.id);
        return save(null, 204);
      }
    }
  }
  if (path === "/agent/analyze" && method === "POST") {
    data.consultations.unshift({ ...body as Pick<Consultation, "patient_id" | "symptoms">, id: data.nextId++, analysis, created_at: now });
    return save({ analysis });
  }
  if (path === "/agent/history" && method === "GET") {
    const offset = Number(params?.offset ?? 0);
    return reply({ consultations: data.consultations.slice(offset, offset + Number(params?.limit ?? 20)), total: data.consultations.length });
  }
  const consultation = /^\/agent\/history\/(\d+)$/.exec(path);
  if (consultation && method === "DELETE") {
    data.consultations = data.consultations.filter(({ id }) => id !== Number(consultation[1]));
    return save({ consultation_id: Number(consultation[1]) });
  }

  const appointment = /^\/appointments(?:\/(\d+))?$/.exec(path);
  if (appointment) {
    const id = Number(appointment[1]);
    if (method === "GET") {
      const start = time(String(params?.start));
      const end = time(String(params?.end));
      return reply(data.appointments.filter((row) => time(row.starts_at) < end && time(row.ends_at) > start)
        .sort((a, b) => time(a.starts_at) - time(b.starts_at)));
    }
    if (method === "POST" || method === "PUT") {
      const fields = body as AppointmentFields;
      const start = time(fields.starts_at);
      const end = time(fields.ends_at);
      if (!(start < end)) return reject(422, "Окончание приёма должно быть позже начала.");
      if (!data.patients.some(({ id: patient }) => patient === fields.patient_id)) return reject(404, "Пациент не найден.");
      if (fields.status !== "cancelled" && data.appointments.some((row) => row.id !== id && row.status !== "cancelled" &&
        time(row.starts_at) < end && time(row.ends_at) > start)) {
        return reject(409, "На это время уже назначен приём.");
      }
      if (method === "POST") {
        const row = { ...fields, id: data.nextId++ };
        data.appointments.push(row);
        return save(row, 201);
      }
      const row = data.appointments.find((entry) => entry.id === id);
      if (!row) return reject(404, "Приём не найден.");
      return save(Object.assign(row, fields));
    }
  }
  return reject(404, "Этот запрос недоступен в демо.");
}
