import api from "./client";
import { appointmentLabels, type AppointmentStatus } from "./appointments";

export type ClinicRole = "manager" | "receptionist" | "doctor";
export type EmployeeRole = Exclude<ClinicRole, "manager">;

export interface ClinicInfo {
  id: number;
  name: string;
  role: ClinicRole;
  address?: string | null;
}

export interface Doctor {
  id: number;
  name: string;
}

export interface RegistryPatient {
  id: number;
  full_name: string;
  birth_date: string | null;
}

export interface ClinicVisitFields {
  patient_id: number;
  doctor_id: number;
  starts_at: string;
  ends_at: string;
}

export interface ClinicVisit extends ClinicVisitFields {
  id: number;
  patient_name: string;
  doctor_name: string;
  arrived_at: string | null;
  started_at: string | null;
  status: AppointmentStatus;
  summary: string | null;
  patient_report: string | null;
}

export function visitLabel(visit: Pick<ClinicVisit, "status" | "started_at" | "arrived_at">) {
  if (visit.status === "scheduled" && visit.arrived_at) return visit.started_at ? "На приёме" : "В очереди";
  return appointmentLabels[visit.status];
}

export async function getQueue(clinicId: number, signal: AbortSignal) {
  return (await api.get<ClinicVisit[]>(`/clinics/${clinicId}/queue`, { signal })).data;
}

export type QueueAction = "arrive" | "start" | "withdraw";

export async function changeQueue(clinicId: number, visitId: number, action: QueueAction) {
  await api.post(`/clinics/${clinicId}/visits/${visitId}/${action}`);
}

export interface Workload extends Doctor {
  scheduled: number;
  completed: number;
  cancelled: number;
}

export const clinicRoles: Record<ClinicRole, string> = {
  manager: "Руководитель",
  doctor: "Врач",
  receptionist: "Регистратор",
};

export async function listClinics(signal: AbortSignal) {
  const { data } = await api.get<ClinicInfo[]>("/clinics/", { signal });
  return data;
}

export async function createClinic(name: string) {
  const { data } = await api.post<ClinicInfo>("/clinics/", { name });
  return data;
}

export async function joinClinic(token: string) {
  const { data } = await api.post<ClinicInfo>("/clinics/join", { token });
  return data;
}

export async function inviteEmployee(clinicId: number, email: string, role: EmployeeRole) {
  const { data } = await api.post<{ token: string; expires_at: string }>(`/clinics/${clinicId}/invitations`, { email, role });
  return data;
}

export async function getClinicRoster(clinicId: number, signal: AbortSignal) {
  const [doctors, patients] = await Promise.all([
    api.get<Doctor[]>(`/clinics/${clinicId}/doctors`, { signal }),
    api.get<RegistryPatient[]>(`/clinics/${clinicId}/patients`, { signal }),
  ]);
  return { doctors: doctors.data, patients: patients.data };
}

export async function addClinicPatient(clinicId: number, full_name: string, birth_date: string | null) {
  await api.post(`/clinics/${clinicId}/patients`, { full_name, birth_date });
}

export async function getClinicVisits(clinicId: number, start: string, end: string, signal: AbortSignal) {
  const { data } = await api.get<ClinicVisit[]>(`/clinics/${clinicId}/visits`, { params: { start, end }, signal });
  return data;
}

export async function getPatientVisitHistory(
  clinicId: number,
  patientId: number,
  status: AppointmentStatus | "",
  offset: number,
  limit: number,
  signal: AbortSignal,
) {
  const { data } = await api.get<{ patient: RegistryPatient; visits: ClinicVisit[]; total: number; can_read_documents: boolean }>(
    `/clinics/${clinicId}/patients/${patientId}/history`,
    { params: { visit_status: status || undefined, offset, limit }, signal },
  );
  return data;
}

export async function getClinicWorkload(clinicId: number, start: string, end: string, signal: AbortSignal) {
  const { data } = await api.get<Workload[]>(`/clinics/${clinicId}/workload`, { params: { start, end }, signal });
  return data;
}

export async function saveClinicVisit(clinicId: number, fields: ClinicVisitFields, edit?: { id: number; status: "scheduled" | "cancelled" }) {
  const path = `/clinics/${clinicId}/visits`;
  if (edit) {
    await api.put(`${path}/${edit.id}`, { ...fields, status: edit.status });
  } else {
    await api.post(path, fields);
  }
}

export async function completeClinicVisit(clinicId: number, visitId: number, summary: string, report: string) {
  await api.post(`/clinics/${clinicId}/visits/${visitId}/complete`, { summary, patient_report: report.trim() || null });
}
