
import api from "./client";

export interface Patient {
  id: number;
  full_name: string;
  birth_date: string | null;
  gender: string | null;
  created_at: string | null;
}

export interface PatientCreate {
  full_name: string;
  birth_date: string | null;
  gender: string | null;
}

export const getPatients = async (signal?: AbortSignal): Promise<Patient[]> => {
  const response = await api.get<Patient[]>("/patients/", { signal });
  return response.data;
};

export async function getPatient(id: number, signal: AbortSignal): Promise<Patient> {
  const { data } = await api.get<Patient>(`/patients/${id}`, { signal });
  return data;
}

export const createPatient = async (
  patient: PatientCreate
): Promise<Patient> => {
  const response = await api.post<Patient>("/patients/", patient);
  return response.data;
};

export const updatePatient = async (
  patientId: number,
  patient: PatientCreate
): Promise<Patient> => {
  const response = await api.put<Patient>(
    `/patients/${patientId}`,
    patient
  );
  return response.data;
};

export const deletePatient = async (patientId: number): Promise<void> => {
  await api.delete(`/patients/${patientId}`);
};
