const tokenKey = "access_token";
const sessionEvent = "medcore-session-change";

export function getAccessToken() {
  return localStorage.getItem(tokenKey);
}

export function setAccessToken(token: string | null) {
  if (token) {
    localStorage.setItem(tokenKey, token);
  } else {
    localStorage.removeItem(tokenKey);
  }
  window.dispatchEvent(new Event(sessionEvent));
}

export function subscribeToSession(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === tokenKey || event.key === null)) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(sessionEvent, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(sessionEvent, callback);
  };
}
