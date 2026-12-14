import api from "./client";

export interface Statistics {
  patients: number;
  ai_consultations: number;
  medical_records: number;
}

export interface Consultation {
  id: number;
  patient_id: number | null;
  symptoms: string;
  analysis: string;
  created_at: string;
}

export interface ConsultationHistory {
  consultations: Consultation[];
  total: number;
}

export async function getStatistics(signal: AbortSignal): Promise<Statistics> {
  const { data } = await api.get<Statistics>("/statistics/summary", { signal });
  return data;
}

export async function getConsultations(offset: number, limit: number, signal: AbortSignal) {
  const { data } = await api.get<ConsultationHistory>("/agent/history", {
    signal,
    params: { offset, limit },
  });
  return data;
}

export async function analyzeSymptoms(symptoms: string, patientId: number | null): Promise<string> {
  const { data } = await api.post<{ analysis: string }>("/agent/analyze", {
    symptoms,
    patient_id: patientId,
  });
  return data.analysis;
}

export async function deleteConsultation(id: number): Promise<void> {
  await api.delete(`/agent/history/${id}`);
}
