import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Eye, EyeOff, ShieldCheck, Moon, Sun } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useUI } from "./state";
import { api } from "./utils";
import { Button } from "./components/ui/button";
import { Brand } from "./App";
export default function SignIn({ session, expired }) {
  const [register, setRegister] = useState(false),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { dark, toggle } = useUI();
  const navigate = useNavigate();
  const { data, isError } = useQuery({
    queryKey: ["access"],
    queryFn: () => api("access"),
    retry: 2,
  });
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(
        register ? "register" : "login",
        Object.fromEntries(new FormData(event.currentTarget)),
      );
      if (expired) session(false);
      session(true);
      navigate("/");
    } catch (e) {
      setError(
        e.status
          ? e.message
          : "Cannot reach the server. Check your connection and retry.",
      );
      setBusy(false);
    }
  }
  const title = register ? "Create account" : "Sign in";
  return (
    <div className="authLayout">
      <section className="identity">
        <Brand />
        <div className="authArtwork" aria-hidden="true">
          <svg viewBox="0 0 560 480" fill="none">
            {Array.from({ length: 27 }, (_, i) => (
              <g
                key={i}
                transform={`translate(${56 + i * 3.8} ${95 - i * 2.4})`}
                stroke={`hsl(${215 + i * 0.45} 96% ${32 + i * 1.9}%)`}
                strokeWidth="1.4"
              >
                <path d="M12 117Q12 100 31 94L356 0Q378 -5 378 15V72L12 179Z M12 209L305 124V181Q305 200 285 206L12 286Z M12 316L139 279V334Q139 351 121 357L32 383Q12 389 12 370Z" />
              </g>
            ))}
          </svg>
        </div>
        <div className="identityText">
          <h1>
            Every position.
            <br />
            One clear picture.
          </h1>
          <p>Portfolio tracking and investment intelligence</p>
        </div>
      </section>
      <section className="authPanel">
        <button
          className="authTheme"
          aria-label="Toggle theme"
          onClick={toggle}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
        <form className="stack" onSubmit={submit}>
          <div className="mobile">
            <Brand />
          </div>
          <h2>{register ? "Create your account" : "Welcome back"}</h2>
          <p>
            {register
              ? "Set up your private portfolio."
              : "Sign in to your FolioIQ workspace."}
          </p>
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <span className="password">
              <input
                name="password"
                type={visible ? "text" : "password"}
                minLength={12}
                maxLength={128}
                required
                placeholder={
                  register ? "At least 12 characters" : "Enter your password"
                }
                autoComplete={register ? "new-password" : "current-password"}
              />
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </label>
          {(!navigator.onLine || (!data && !isError)) && (
            <p role="status">
              {!navigator.onLine
                ? "You’re offline. Reconnect to sign in."
                : "Connecting securely… A cold start can take a minute."}
            </p>
          )}
          {(error || expired || isError) && (
            <p role="alert" className="down">
              {error ||
                (isError
                  ? "API unavailable. Check the backend and retry."
                  : "Your session expired. Sign in again.")}
            </p>
          )}
          <Button disabled={busy}>
            {busy ? "Please wait…" : title}
            <ArrowRight />
          </Button>
          {data?.registration && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setError("");
                setRegister(!register);
              }}
            >
              {register ? "Back to sign in" : "Create account"}
            </button>
          )}
          <small>
            <ShieldCheck /> Private workspace · Read-only market access
          </small>
        </form>
      </section>
    </div>
  );
}
