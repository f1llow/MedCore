
import axios, { isAxiosError } from "axios";
import { getAccessToken, setAccessToken } from "./session";
import { isDemo } from "../demoMode";

const api = axios.create({
  baseURL: isDemo ? "/" : import.meta.env.VITE_API_URL || "http://127.0.0.1:8000",
  adapter: import.meta.env.MODE === "demo" ? (request) => import("./demo").then(({ demoRequest }) => demoRequest(request)) : undefined,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = getAccessToken();

  if (token && config.url !== "/auth/login") {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(undefined, (error: unknown) => {
  if (isAxiosError(error) && error.response?.status === 401) {
    const token = getAccessToken();
    if (token && error.config?.headers.get("Authorization") === `Bearer ${token}`) {
      setAccessToken(null);
    }
  }
  return Promise.reject(error);
});

export default api;

export function getErrorMessage(error: unknown, fallback: string): string {
  if (isAxiosError(error)) {
    const detail: unknown = error.response?.data?.detail;
    if (typeof detail === "string") return detail;
  }
  return fallback;
}
