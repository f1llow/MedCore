import { useCallback, useEffect, useState } from "react";

type Result<T> =
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; error: unknown };

export function useRequest<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<Result<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    load(signal)
      .then((data) => {
        if (!signal.aborted) setResult({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setResult({ status: "error", error });
      });

    return () => controller.abort();
  }, [load, attempt]);

  const reload = () => {
    setResult({ status: "loading" });
    setAttempt((previous) => previous + 1);
  };

  const refresh = useCallback(() => setAttempt(previous => previous + 1), []);
  return { result, reload, refresh };
}
