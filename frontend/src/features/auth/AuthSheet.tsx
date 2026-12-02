import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import { Icon } from "../../components/Icon";
import { useT } from "../../lib/i18n";
import { travelerLevelName } from "../../lib/levels";
import { useFocusTrap } from "../../lib/useFocusTrap";
import { useHardwareBack } from "../../lib/useHardwareBack";
import { useSheetDismiss } from "../../lib/useSheetDismiss";
import { useSheetDrag } from "../../lib/useSheetDrag";
import { useAuthStore } from "./authStore";

interface AuthSheetProps {
  open: boolean;
  onClose: () => void;
  reason?: string | null;
  initialView?: "account" | "delete";
}

type AuthMode = "login" | "register";
type AuthView = "account" | "delete";

export function AuthSheet({
  open,
  onClose,
  reason,
  initialView = "account",
}: AuthSheetProps) {
  const t = useT();
  const navigate = useNavigate();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const account = useAuthStore((state) => state.account);
  const busy = useAuthStore((state) => state.busy);
  const error = useAuthStore((state) => state.error);
  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const logout = useAuthStore((state) => state.logout);
  const deleteAccount = useAuthStore((state) => state.deleteAccount);
  const clearError = useAuthStore((state) => state.clearError);
  const [mode, setMode] = useState<AuthMode>("login");
  const [view, setView] = useState<AuthView>(initialView);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [password, setPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { closing, dismiss } = useSheetDismiss(open, onClose, 300);
  useFocusTrap(open, sheetRef, { onEscape: dismiss });
  useHardwareBack(open, dismiss, 100);
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing });

  useEffect(() => {
    if (!open) return;
    setMode("login");
    setView(account ? initialView : "account");
    setPassword("");
    setInviteCode("");
    setDeletePassword("");
    setShowPassword(false);
    clearError();
  }, [open, initialView, clearError]);

  if (!open) return null;

  const submit = async () => {
    if (busy) return;
    const name = username.trim();
    if (!name || !password) return;
    try {
      if (mode === "register") {
        await register({
          username: name,
          password,
          displayName: displayName.trim() || name,
          inviteCode: inviteCode.trim(),
        });
      } else {
        await login({ username: name, password });
      }
      setPassword("");
      dismiss();
    } catch {
      // The store exposes a human-readable error under the form.
    }
  };

  const signOut = async (close: boolean) => {
    await logout();
    setPassword("");
    setMode("login");
    if (close) dismiss();
  };

  const removeAccount = async () => {
    if (!deletePassword || busy) return;
    try {
      await deleteAccount(deletePassword);
    } catch {
      // The store exposes the server's explanation under the password field.
    }
  };

  const initial = (account?.displayName || account?.username || "旅").slice(0, 1);

  return createPortal(
    <div
      className={`rf-auth ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={t("账号")}
    >
      <button
        type="button"
        className="rf-auth__scrim"
        onClick={dismiss}
        aria-label={t("关闭")}
      />
      <div className="rf-auth__sheet" ref={sheetRef}>
        <div className="rf-auth__handle" data-sheet-handle aria-hidden="true" />
        <header className="rf-auth__head" data-sheet-drag-zone>
          <div>
            <h2>
              {view === "delete"
                ? t("注销账号")
                : account
                  ? t("你的账号")
                  : t("账号")}
            </h2>
            <p>
              {view === "delete"
                ? t("此操作不可撤销")
                : account
                  ? t("在这台局域网服务器上留下你的名字")
                  : reason || t("登录后可以发布留痕、参与互动")}
            </p>
          </div>
          <button type="button" onClick={dismiss} aria-label={t("关闭")}>
            <Icon name="close" size={18} />
          </button>
        </header>

        {account ? (
          view === "delete" ? (
            <div className="rf-auth__delete">
              <div className="rf-auth__identity">
                <span className="rf-auth__avatar">
                  {account.avatarUrl ? (
                    <img src={account.avatarUrl} alt="" />
                  ) : (
                    initial
                  )}
                </span>
                <div>
                  <strong>{account.displayName}</strong>
                  <small>
                    @{account.username} · Lv.{account.level} {travelerLevelName(account.level)}
                  </small>
                </div>
              </div>
              <p className="rf-auth__delete-warning">
                {t("这个账号的公开留痕，以及本机上的旅程、记录、照片和旅行日志会一起删除，无法恢复。")}
              </p>
              <label className="rf-auth__delete-field">
                <span>{t("输入密码确认")}</span>
                <input
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                  type="password"
                  autoComplete="current-password"
                  placeholder={t("输入密码")}
                  maxLength={72}
                  disabled={busy}
                  autoFocus
                />
              </label>
              {error && <p className="rf-auth__error">{error}</p>}
              <div className="rf-auth__delete-actions">
                <button
                  type="button"
                  onClick={() => {
                    setView("account");
                    setDeletePassword("");
                    clearError();
                  }}
                  disabled={busy}
                >
                  {t("取消")}
                </button>
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => void removeAccount()}
                  disabled={busy || !deletePassword}
                >
                  {busy ? t("正在注销…") : t("永久注销")}
                </button>
              </div>
            </div>
          ) : (
            <div className="rf-auth__account">
              <div className="rf-auth__identity">
                <span className="rf-auth__avatar">
                  {account.avatarUrl ? (
                    <img src={account.avatarUrl} alt="" />
                  ) : (
                    initial
                  )}
                </span>
                <div>
                  <strong>{account.displayName}</strong>
                  <small>
                    @{account.username} · Lv.{account.level} {travelerLevelName(account.level)}
                  </small>
                </div>
              </div>
              <div className="rf-auth__account-actions">
                <button
                  type="button"
                  className="is-primary"
                  onClick={() => {
                    dismiss();
                    navigate(`/u/${account.id}`);
                  }}
                >
                  {t("查看公开主页")}
                </button>
                <button type="button" onClick={() => void signOut(true)} disabled={busy}>
                  {t("退出登录")}
                </button>
                <button
                  type="button"
                  className="is-danger"
                  onClick={() => {
                    setView("delete");
                    setDeletePassword("");
                    clearError();
                  }}
                  disabled={busy}
                >
                  {t("注销账号")}
                </button>
              </div>
              {error && <p className="rf-auth__error">{error}</p>}
            </div>
          )
        ) : (
          <div className="rf-auth__guest">
            <div className="rf-auth__tabs" role="tablist" aria-label={t("登录或注册")}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={mode === "login" ? "is-active" : ""}
                onClick={() => {
                  setMode("login");
                  clearError();
                }}
              >
                {t("登录")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                className={mode === "register" ? "is-active" : ""}
                onClick={() => {
                  setMode("register");
                  clearError();
                }}
              >
                {t("注册")}
              </button>
            </div>

            <form
              className="rf-auth__form"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <label>
                <span>{t("用户名")}</span>
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder={t("3–24 位中文、字母、数字或下划线")}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={3}
                  maxLength={24}
                  required
                />
              </label>
              {mode === "register" && (
                <label>
                  <span>{t("显示名称")}</span>
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder={t("其他人看到的名字，可稍后修改")}
                    autoComplete="nickname"
                    maxLength={24}
                  />
                </label>
              )}
              {mode === "register" && (
                <label>
                  <span>{t("邀请码")}</span>
                  <input
                    value={inviteCode}
                    onChange={(event) => setInviteCode(event.target.value)}
                    placeholder={t("请输入一次性邀请码")}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={40}
                    required
                  />
                </label>
              )}
              <label>
                <span>{t("密码")}</span>
                <div className="rf-auth__password">
                  <input
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    type={showPassword ? "text" : "password"}
                    placeholder={
                      mode === "register" ? t("至少 6 位") : t("输入密码")
                    }
                    autoComplete={
                      mode === "register" ? "new-password" : "current-password"
                    }
                    minLength={mode === "register" ? 6 : 1}
                    maxLength={72}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? t("隐藏密码") : t("显示密码")}
                  >
                    <Icon name={showPassword ? "eyeOff" : "eye"} size={17} />
                  </button>
                </div>
              </label>

              {error && <p className="rf-auth__error">{error}</p>}

              <button type="submit" className="rf-auth__submit" disabled={busy}>
                {busy
                  ? mode === "register"
                    ? t("正在创建…")
                    : t("正在登录…")
                  : mode === "register"
                    ? t("创建账号")
                    : t("登录")}
              </button>
            </form>

          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
