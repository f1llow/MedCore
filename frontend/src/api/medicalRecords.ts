import api from "./client";

export interface RecordFields {
  title: string;
  record_type: string;
  description: string | null;
}

export interface MedicalRecord extends RecordFields {
  id: number;
  created_at: string | null;
}

export async function getMedicalRecords(patientId: number, signal: AbortSignal) {
  const { data } = await api.get<MedicalRecord[]>(`/patients/${patientId}/records/`, { signal });
  return data;
}

export async function saveMedicalRecord(patientId: number, fields: RecordFields, recordId?: number) {
  const url = `/patients/${patientId}/records/`;
  if (recordId === undefined) {
    await api.post(url, fields);
  } else {
    await api.put(url + recordId, fields);
  }
}

export async function deleteMedicalRecord(patientId: number, recordId: number) {
  await api.delete(`/patients/${patientId}/records/${recordId}`);
}
