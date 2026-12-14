
import { useState } from "react";
import { isAxiosError } from "axios";
import { login, register } from "../api/auth";
import { getErrorMessage } from "../api/client";
import { Stethoscope } from "lucide-react";

function Login() {
  const [registering, setRegistering] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (registering) await register(email, password, fullName);
      await login(email, password);
    } catch (error) {
      setError(registering ? getErrorMessage(error, "Не удалось создать аккаунт.") :
        isAxiosError(error) && error.response?.status === 401
        ? "Неверный email или пароль"
        : "Не удалось войти. Повторите попытку.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <Stethoscope size={42} />
        <h1>MedCore</h1>
        <p>{registering ? "Регистрация" : "Вход в медицинскую систему"}</p>

        {registering && (
          <input value={fullName} aria-label="Имя" placeholder="Имя" autoComplete="name" maxLength={255}
            onChange={(event) => setFullName(event.target.value)} />
        )}

        <input
          type="email"
          aria-label="Email"
          autoComplete="username"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <input
          type="password"
          aria-label="Пароль"
          autoComplete={registering ? "new-password" : "current-password"}
          minLength={registering ? 8 : undefined}
          placeholder="Пароль"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {error && <p className="login-error" role="alert">{error}</p>}

        <button type="submit" disabled={loading}>
          {loading ? "Подождите…" : registering ? "Зарегистрироваться" : "Войти"}
        </button>
        <button type="button" className="workspace-button" disabled={loading} onClick={() => {
          setRegistering(!registering);
          setError("");
          setPassword("");
        }}>
          {registering ? "Вернуться ко входу" : "Создать аккаунт"}
        </button>
      </form>
    </div>
  );
}

export default Login;
