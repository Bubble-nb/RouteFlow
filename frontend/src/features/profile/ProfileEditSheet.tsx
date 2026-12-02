import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../components/Icon";
import { useAuthStore } from "../auth/authStore";
import { makeAvatarDataUrl } from "./avatarImage";
import { useFocusTrap } from "../../lib/useFocusTrap";
import { useHardwareBack } from "../../lib/useHardwareBack";
import { useSheetDismiss } from "../../lib/useSheetDismiss";
import { useSheetDrag } from "../../lib/useSheetDrag";

interface ProfileEditSheetProps {
  open: boolean;
  onClose: () => void;
}

const USERNAME_RE = /^[A-Za-z0-9_一-龥]{3,24}$/u;

export function ProfileEditSheet({ open, onClose }: ProfileEditSheetProps) {
  const account = useAuthStore((state) => state.account);
  const busy = useAuthStore((state) => state.busy);
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarIsNew, setAvatarIsNew] = useState(false);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { closing, dismiss } = useSheetDismiss(open, onClose, 360);
  useFocusTrap(open, sheetRef, { onEscape: dismiss });
  useHardwareBack(open, dismiss, 120);
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing });

  useEffect(() => {
    if (!open) return;
    setDisplayName(account?.displayName ?? "");
    setUsername(account?.username ?? "");
    setBio(account?.bio ?? "");
    setAvatarPreview(account?.avatarUrl ?? null);
    setAvatarIsNew(false);
    setRemoveAvatar(false);
    setError(null);
    setSaved(false);
    setProcessing(false);
    if (fileRef.current) fileRef.current.value = "";
  }, [open]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const initial = (displayName || account?.displayName || account?.username || "旅").slice(0, 1);
  const usernameLocked = account?.username === "routeflow_judge";

  const chooseAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setProcessing(true);
    try {
      const dataUrl = await makeAvatarDataUrl(file);
      setAvatarPreview(dataUrl);
      setAvatarIsNew(true);
      setRemoveAvatar(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "头像处理失败，请换一张试试。");
    } finally {
      setProcessing(false);
    }
  };

  const clearAvatar = () => {
    setAvatarPreview(null);
    setAvatarIsNew(false);
    setRemoveAvatar(Boolean(account?.avatarUrl));
  };

  const save = async () => {
    if (!account || busy || processing || saved) return;
    const cleanName = displayName.trim();
    const cleanUsername = username.trim();
    if (!cleanName) {
      setError("名字不能为空。");
      return;
    }
    if (!USERNAME_RE.test(cleanUsername)) {
      setError("账号昵称需为 3–24 位中文、字母、数字或下划线。");
      return;
    }
    setError(null);
    try {
      await updateProfile({
        username: cleanUsername,
        displayName: cleanName,
        bio: bio.trim().slice(0, 60),
        avatar: avatarIsNew && avatarPreview ? avatarPreview : undefined,
        removeAvatar: removeAvatar && !avatarIsNew,
      });
      setSaved(true);
      savedTimerRef.current = window.setTimeout(() => {
        savedTimerRef.current = null;
        dismiss();
      }, 620);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存失败，请稍后再试。");
    }
  };

  return createPortal(
    <div className={`rf-profile-edit ${closing ? "is-closing" : ""}`}>
      <button
        type="button"
        className="rf-profile-edit__scrim"
        onClick={dismiss}
        aria-label="关闭"
      />
      <div
        className="rf-profile-edit__sheet"
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="编辑个人资料"
      >
        <div className="rf-profile-edit__handle" data-sheet-handle aria-hidden="true" />
        <span className="rf-profile-edit__glow" aria-hidden="true" />
        <header className="rf-profile-edit__head" data-sheet-drag-zone>
          <div>
            <p>RouteFlow 账号</p>
            <h2>编辑个人资料</h2>
          </div>
          <button
            type="button"
            className="rf-profile-edit__close"
            onClick={dismiss}
            aria-label="关闭"
          >
            <Icon name="close" size={17} />
          </button>
        </header>

        <div className="rf-profile-edit__avatar-row">
          <button
            type="button"
            className="rf-profile-edit__avatar"
            onClick={() => fileRef.current?.click()}
            aria-label="更换头像"
            disabled={processing}
          >
            {avatarPreview ? (
              <img src={avatarPreview} alt="" />
            ) : (
              <span>{initial}</span>
            )}
            <span className="rf-profile-edit__camera" aria-hidden="true">
              <Icon name="camera" size={15} />
            </span>
            {processing && <span className="rf-profile-edit__avatar-busy" />}
          </button>
          <div className="rf-profile-edit__avatar-copy">
            <strong>头像</strong>
            <div className="rf-profile-edit__avatar-actions">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={processing}
              >
                {processing ? "处理中…" : "选择照片"}
              </button>
              {avatarPreview && (
                <button type="button" onClick={clearAvatar} disabled={processing}>
                  移除
                </button>
              )}
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => void chooseAvatar(event)}
          />
        </div>

        <div className="rf-profile-edit__uid">
          <span>UID</span>
          <strong>{account?.uid || "—"}</strong>
        </div>

        <label className="rf-profile-edit__field">
          <span>姓名</span>
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={24}
            placeholder="别人会看到的名字"
            autoComplete="name"
          />
        </label>

        <label className="rf-profile-edit__field">
          <span>账号昵称</span>
          <div className="rf-profile-edit__handle-input">
            <span aria-hidden="true">@</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={24}
              placeholder="routeflow"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              disabled={usernameLocked}
            />
          </div>
          <small>
            {usernameLocked
              ? "评委体验账号的登录名固定；姓名和头像仍可修改。"
              : "账号昵称也用于登录；修改后请用新昵称登录。"}
          </small>
        </label>

        <label className="rf-profile-edit__field">
          <span>个人简介</span>
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            maxLength={60}
            rows={3}
            placeholder="写一句介绍自己（60 字以内）"
          />
          <small className="rf-profile-edit__bio-count">
            {Array.from(bio).length}/60
          </small>
        </label>

        {error && (
          <p className="rf-profile-edit__error" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className={`rf-profile-edit__save ${saved ? "is-saved" : ""}`}
          onClick={() => void save()}
          disabled={!account || busy || processing || saved}
        >
          {saved ? (
            <>
              <Icon name="check" size={17} /> 已保存
            </>
          ) : busy ? (
            "保存中…"
          ) : (
            "保存资料"
          )}
        </button>
      </div>
    </div>,
    document.body,
  );
}
