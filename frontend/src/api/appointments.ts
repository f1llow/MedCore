import api from "./client";

export type AppointmentStatus = "scheduled" | "completed" | "cancelled";

export interface AppointmentFields {
  patient_id: number;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  note: string | null;
}

export interface Appointment extends AppointmentFields {
  id: number;
}

export const appointmentLabels: Record<AppointmentStatus, string> = {
  scheduled: "Запланирован",
  completed: "Завершён",
  cancelled: "Отменён",
};

export async function getAppointments(start: string, end: string, signal: AbortSignal) {
  const { data } = await api.get<Appointment[]>("/appointments/", { params: { start, end }, signal });
  return data;
}

export async function saveAppointment(fields: AppointmentFields, id?: number) {
  if (id === undefined) {
    await api.post("/appointments/", fields);
  } else {
    await api.put(`/appointments/${id}`, fields);
  }
}
