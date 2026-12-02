import { useEffect, useState, type FormEvent } from "react";

import { Icon } from "../../components/Icon";
import { ApiError } from "../../services/api";
import { useAuthStore } from "../auth/authStore";
import { Wordmark } from "./Wordmark";
import "./login.css";

const copy = {
  zh: {
    username: "账号",
    usernamePlaceholder: "请输入账号",
    displayName: "显示名称",
    displayNamePlaceholder: "别人会看到的名字（可选）",
    password: "密码",
    passwordPlaceholder: "请输入密码",
    passwordPlaceholderRegister: "请输入密码（至少6位）",
    invite: "邀请码",
    invitePlaceholder: "请输入一次性邀请码",
    reveal: "显示密码",
    conceal: "隐藏密码",
    submit: "登录",
    pending: "正在登录…",
    registerSubmit: "创建账号",
    registerPending: "正在创建…",
    invalid: "账号或密码不正确，请重新输入。",
    unavailable: "连接失败，请稍后再试。",
    limited: "尝试次数过多，请稍后再试。",
    register: "注册账号",
    backToLogin: "去登录",
    forgot: "忘记密码",
    other: "其他方式登录",
    contact: "请联系管理员重置密码。",
    apple: "使用 Apple 登录",
    wechat: "使用微信登录",
    mail: "使用邮箱登录",
    usernameTaken: "这个账号名已经有人用了，换一个试试。",
    usernameInvalid: "账号名需为 3–24 位中文、字母、数字或下划线。",
    passwordShort: "密码至少需要 6 位。",
    inviteRequired: "请填写邀请码。",
    inviteInvalid: "这个邀请码无效或已经被使用。",
    inviteNote: "邀请码由管理员发放，每个邀请码只能注册一个账号。",
    judgeDemo: "评委体验",
    judgeDemoPending: "正在进入体验…",
    judgeDemoError: "评委体验账号暂时不可用。",
  },
  en: {
    username: "Username",
    usernamePlaceholder: "Enter username",
    displayName: "Display name",
    displayNamePlaceholder: "The name others see (optional)",
    password: "Password",
    passwordPlaceholder: "Enter password",
    passwordPlaceholderRegister: "Enter password (at least 6 characters)",
    invite: "Invite code",
    invitePlaceholder: "Enter your one-time invite code",
    reveal: "Show password",
    conceal: "Hide password",
    submit: "Sign in",
    pending: "Signing in…",
    registerSubmit: "Create account",
    registerPending: "Creating…",
    invalid: "Check your username and password and try again.",
    unavailable: "Couldn’t connect. Please try again.",
    limited: "Too many attempts. Please try again shortly.",
    register: "Create account",
    backToLogin: "Back to sign in",
    forgot: "Forgot password",
    other: "Other ways to sign in",
    contact: "Contact your administrator to reset your password.",
    apple: "Sign in with Apple",
    wechat: "Sign in with WeChat",
    mail: "Sign in with email",
    usernameTaken: "That username is already taken. Try another.",
    usernameInvalid: "Use 3–24 letters, numbers, Chinese or underscores.",
    passwordShort: "Your password needs at least 6 characters.",
    inviteRequired: "Enter your invite code.",
    inviteInvalid: "That invite code is invalid or already used.",
    inviteNote: "Invite codes are issued by the administrator. Each code can create one account.",
    judgeDemo: "Judge demo",
    judgeDemoPending: "Opening demo…",
    judgeDemoError: "The judge demo account is unavailable.",
  },
} as const;

const providers = ["apple", "wechat", "mail"] as const;

function ProviderIcon({ name }: { name: (typeof providers)[number] }) {
  return (
    <svg className="rf-login__provider-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {name === "apple" && <path d="M17.05 12.54c.03 3.02 2.65 4.03 2.68 4.04-.02.07-.42 1.44-1.39 2.85-.84 1.23-1.71 2.45-3.08 2.48-1.35.02-1.78-.8-3.32-.8s-2.03.77-3.3.82c-1.32.05-2.33-1.34-3.18-2.56-1.73-2.5-3.04-7.06-1.27-10.15.88-1.54 2.46-2.51 4.17-2.53 1.3-.03 2.53.88 3.33.88.8 0 2.29-1.09 3.87-.93.66.03 2.5.27 3.69 2.03-.1.06-2.2 1.28-2.2 3.87ZM14.53 5.03c.7-.84 1.18-2 1.05-3.16-1.01.04-2.23.68-2.96 1.52-.65.75-1.22 1.95-1.06 3.08 1.12.09 2.27-.58 2.97-1.44Z" />}
      {name === "wechat" && <path fillRule="evenodd" d="M9 2.6c4.22 0 7.69 2.54 8.31 5.86-.45-.07-.91-.11-1.38-.11-4.3 0-7.85 2.9-7.85 6.65 0 .35.03.69.09 1.02a11.4 11.4 0 0 1-2.24-.44l-3.07 1.55.7-2.92C1.73 12.93.6 11.2.6 9.29.6 5.59 4.37 2.6 9 2.6ZM5.8 6.86a.98.98 0 1 0 0 1.96.98.98 0 0 0 0-1.96Zm5.94 0a.98.98 0 1 0 0 1.96.98.98 0 0 0 0-1.96Zm4.2 2.62c4 0 7.24 2.53 7.24 5.66 0 1.65-.9 3.14-2.35 4.18l.54 2.24-2.37-1.18c-.94.29-1.98.43-3.06.43-4 0-7.24-2.53-7.24-5.67s3.24-5.66 7.24-5.66Zm-2.48 3.22a.85.85 0 1 0 0 1.7.85.85 0 0 0 0-1.7Zm4.98 0a.85.85 0 1 0 0 1.7.85.85 0 0 0 0-1.7Z" />}
      {name === "mail" && <path fillRule="evenodd" d="M3.5 4.3h17a2 2 0 0 1 2 2v.19L12 13.44 1.5 6.49V6.3a2 2 0 0 1 2-2Zm19 4.2v9.2a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2V8.5l10.09 6.67a.76.76 0 0 0 .82 0L22.5 8.5Z" />}
    </svg>
  );
}

export function Login({
  english,
  animate,
  brandLanded,
  leaving = false,
}: {
  english: boolean;
  animate: boolean;
  brandLanded: boolean;
  leaving?: boolean;
}) {
  const t = copy[english ? "en" : "zh"];
  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [demoPending, setDemoPending] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  // Prompt bubbles settle in and then leave on their own; because the bubble
  // stays mounted, the opacity/translate transition also animates the exit.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const changeMode = (next: "login" | "register") => {
    setMode(next);
    setError(undefined);
    setNotice(undefined);
  };

  async function enterDemo() {
    if (pending || demoPending) return;
    setDemoPending(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await login({
        username: "routeflow_judge",
        password: "Judge2026!",
      });
    } catch {
      setError(t.judgeDemoError);
      setDemoPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const inviteCode = String(form.get("inviteCode") ?? "").trim();
    if (mode === "register" && password.length < 6) {
      setError(t.passwordShort);
      return;
    }
    if (mode === "register" && !inviteCode) {
      setError(t.inviteRequired);
      return;
    }
    setPending(true);
    setError(undefined);
    setNotice(undefined);
    try {
      if (mode === "register") {
        await register({
          username,
          password,
          displayName: String(form.get("displayName") ?? "").trim(),
          inviteCode,
        });
      } else {
        await login({ username, password });
      }
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : "";
      if (code === "AUTH_INVALID_CREDENTIALS") setError(t.invalid);
      else if (code === "AUTH_USERNAME_TAKEN") setError(t.usernameTaken);
      else if (code === "AUTH_USERNAME_INVALID") setError(t.usernameInvalid);
      else if (code === "INVITE_REQUIRED") setError(t.inviteRequired);
      else if (code === "INVITE_INVALID") setError(t.inviteInvalid);
      else if (code === "NETWORK_ERROR") setError(t.unavailable);
      else setError(failure instanceof Error ? failure.message : t.unavailable);
      setPending(false);
    }
  }

  return (
    <main
      className="rf-login"
      data-enter={animate}
      data-brand-landed={brandLanded}
      data-mode={mode}
      data-leaving={leaving}
      aria-label={t.submit}
    >
      <div className="rf-login__backdrop" aria-hidden="true" />
      <header className="rf-login__brand">
        <div className="rf-login__rise rf-login__rise--logo">
          <svg className="rf-login__route" viewBox="0 0 54 44" fill="currentColor" aria-hidden="true">
            <path d="M39 20c-13-.7-29 1.2-35 5.4-9.3 6.6 5.9 13.2 23.1 18 5.6 1.6 9.5-5 4.5-7.3C24.9 33 10 28 14 25.6c3.2-2 13.3-3.7 25-4.5Z" />
            <path className="rf-login__pin" fillRule="evenodd" d="M45.5 2a8.2 8.2 0 0 0-8.2 8.2c0 4.1 4.7 9.7 7 12.6a1.5 1.5 0 0 0 2.4 0c2.3-2.9 7-8.5 7-12.6A8.2 8.2 0 0 0 45.5 2Zm0 5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Z" />
          </svg>
          <Wordmark />
        </div>
        <p className="rf-login__tagline rf-login__rise rf-login__rise--tagline">Record Your Journey</p>
      </header>

      <div className="rf-login__controls">
        <form
          className="rf-login__form"
          onSubmit={submit}
          onInput={() => {
            setError(undefined);
            setNotice(undefined);
          }}
          aria-busy={pending}
        >
          <p
            className={`rf-login__message ${error ? "is-visible" : ""}`}
            role={error ? "alert" : undefined}
            aria-live="polite"
            id="rf-login-error"
          >
            {error ?? ""}
          </p>
          <div
            className={`rf-login__display-name ${
              mode === "register" ? "is-visible" : ""
            }`}
            aria-hidden={mode !== "register"}
          >
            <div>
              <label className="rf-login__field">
                <Icon name="users" size={23} />
                <input
                  name="displayName"
                  aria-label={t.displayName}
                  placeholder={t.displayNamePlaceholder}
                  autoComplete="nickname"
                  maxLength={24}
                  disabled={mode !== "register" || pending}
                  tabIndex={mode === "register" ? undefined : -1}
                  readOnly={pending}
                />
              </label>
            </div>
          </div>
          <div className="rf-login__rise rf-login__rise--username">
            <label className="rf-login__field">
              <Icon name="user" size={24} />
              <input
                name="username"
                aria-label={t.username}
                placeholder={t.usernamePlaceholder}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                minLength={mode === "register" ? 3 : 1}
                maxLength={24}
                required
                readOnly={pending}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "rf-login-error" : undefined}
              />
            </label>
          </div>
          <div className="rf-login__rise rf-login__rise--password">
            <div className="rf-login__field rf-login__field--password">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M6.5 9V7a5.5 5.5 0 1 1 11 0v2M12 15v2" />
                <rect x="3.8" y="9" width="16.4" height="13" rx="2.7" />
                <circle cx="12" cy="14" r=".8" fill="currentColor" />
              </svg>
              <input
                id="rf-login-password"
                name="password"
                type={visible ? "text" : "password"}
                aria-label={t.password}
                placeholder={mode === "register" ? t.passwordPlaceholderRegister : t.passwordPlaceholder}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                autoCapitalize="none"
                spellCheck={false}
                minLength={mode === "register" ? 6 : 1}
                maxLength={72}
                required
                readOnly={pending}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "rf-login-error" : undefined}
              />
              <button
                type="button"
                className="rf-login__visibility"
                aria-controls="rf-login-password"
                aria-label={visible ? t.conceal : t.reveal}
                data-visible={visible}
                onClick={() => setVisible(!visible)}
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
                  <path d="M2.5 12s3.3-6.4 9.5-6.4 9.5 6.4 9.5 6.4-3.3 6.4-9.5 6.4S2.5 12 2.5 12Z" />
                  <circle cx="12" cy="12" r="2.8" />
                  <path className="rf-login__eye-slash" d="m4 4 16 16" />
                </svg>
              </button>
            </div>
          </div>
          {mode === "register" && (
            <div className="rf-login__rise rf-login__rise--invite">
              <label className="rf-login__field">
                <Icon name="shield" size={23} />
                <input
                  name="inviteCode"
                  aria-label={t.invite}
                  placeholder={t.invitePlaceholder}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={40}
                  required
                  readOnly={pending}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "rf-login-error" : undefined}
                />
              </label>
            </div>
          )}
          <div className="rf-login__rise rf-login__rise--submit">
            <button className="rf-login__submit" type="submit" disabled={pending}>
              <span role="status">
                {pending
                  ? mode === "register"
                    ? t.registerPending
                    : t.pending
                  : mode === "register"
                    ? t.registerSubmit
                    : t.submit}
              </span>
            </button>
          </div>
        </form>
        <footer className="rf-login__extras rf-login__rise rf-login__rise--extras">
          <div className="rf-login__assist">
            <button
              type="button"
              onClick={() => changeMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login" ? t.register : t.backToLogin}
            </button>
            <button type="button" onClick={() => setNotice(t.contact)}>{t.forgot}</button>
          </div>
          <p className="rf-login__separator">{t.other}</p>
          <div className="rf-login__providers" role="group" aria-label={t.other}>
            {providers.map((provider) => (
              <button
                className="rf-login__provider"
                key={provider}
                type="button"
                aria-label={t[provider]}
                aria-disabled="true"
              >
                <ProviderIcon name={provider} />
              </button>
            ))}
          </div>
          <p
            className={`rf-login__notice ${notice ? "is-visible" : ""}`}
            role="status"
            aria-live="polite"
          >
            {notice ?? ""}
          </p>
        </footer>
        <button
          type="button"
          className="rf-login__demo"
          onClick={() => void enterDemo()}
          disabled={demoPending || pending}
        >
          <Icon name="users" size={16} />
          {demoPending ? t.judgeDemoPending : t.judgeDemo}
        </button>
        <p className="rf-login__invite-note">{t.inviteNote}</p>
      </div>
    </main>
  );
}
