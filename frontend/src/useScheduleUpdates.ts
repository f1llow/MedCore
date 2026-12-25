import { useEffect, useState } from "react";
import api from "./api/client";
import { getAccessToken } from "./api/session";

export function useScheduleUpdates(path: string, refresh: () => void) {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const url = new URL(api.defaults.baseURL + "/updates/" + path, window.location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: number | undefined;
    let delay = 1000;
    function connect() {
      const token = getAccessToken();
      if (!token || stopped) return;
      const stream = new WebSocket(url);
      socket = stream;
      stream.onopen = () => stream.send(token);
      stream.onmessage = ({ data }) => {
        if (stopped) return;
        if (data === "ready") {
          setConnected(true);
          delay = 1000;
        }
        if (data === "ready" || data === "refresh") refresh();
      };
      stream.onclose = ({ code }) => {
        if (stopped) return;
        setConnected(false);
        if (code === 4403) {
          refresh();
          return;
        }
        timer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
    }
    timer = window.setTimeout(connect, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [path, refresh]);
  return connected;
}
