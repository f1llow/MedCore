import api from "./client";
import type { AppointmentStatus } from "./appointments";

export type EventKind = "record" | "consultation" | "appointment";

export interface TimelineEvent {
  id: number;
  kind: EventKind;
  occurred_at: string | null;
  title: string;
  description: string | null;
  detail: string | null;
  appointment_status: AppointmentStatus | null;
  ends_at: string | null;
}

export async function getTimeline(patientId: number, kind: EventKind | "", offset: number, limit: number, signal: AbortSignal) {
  const { data } = await api.get<{ events: TimelineEvent[]; total: number }>(`/patients/${patientId}/timeline`, {
    params: { kind: kind || undefined, offset, limit }, signal,
  });
  return data;
}
