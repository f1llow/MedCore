
import api from "./client";
import { setAccessToken } from "./session";

interface LoginResponse {
  access_token: string;
  token_type: string;
}

export interface UserProfile {
  email: string;
  full_name: string | null;
  two_factor: boolean;
}

export async function register(email: string, password: string, fullName: string): Promise<void> {
  await api.post("/auth/register", { email, password, full_name: fullName.trim() || null });
}

export const login = async (
  email: string,
  password: string,
  code?: string
): Promise<LoginResponse> => {
  const response = await api.post<LoginResponse>("/auth/login", {
    email,
    password,
    code,
  });

  setAccessToken(response.data.access_token);

  return response.data;
};

export async function getProfile(signal: AbortSignal): Promise<UserProfile> {
  const { data } = await api.get<UserProfile>("/auth/me", { signal });
  return data;
}
