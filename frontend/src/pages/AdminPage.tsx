import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { saveBlob } from "../lib/deviceDownloads";
import { useT } from "../lib/i18n";
import { api } from "../services/api";
import { useAuthStore } from "../features/auth/authStore";
import type {
  AdminCloudAccount,
  AdminContent,
  AdminInvite,
  AdminOverview,
  AdminUser,
} from "../types/api";
import "../features/admin/admin.css";

type AdminTab = "invites" | "users" | "content" | "cloud";

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function AdminPage() {
  const t = useT();
  const navigate = useNavigate();
  const askConfirm = useConfirm();
  const account = useAuthStore((state) => state.account);
  const isAdmin = Boolean(account?.isAdmin);
  const [tab, setTab] = useState<AdminTab>("invites");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [content, setContent] = useState<AdminContent | null>(null);
  const [cloudAccounts, setCloudAccounts] = useState<AdminCloudAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCodes, setNewCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const unusedCount = useMemo(
    () => invites.filter((invite) => !invite.usedAt).length,
    [invites],
  );

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        overviewResult,
        inviteResult,
        userResult,
        contentResult,
        cloudResult,
      ] = await Promise.all([
        api.adminOverview(),
        api.adminInvites(),
        api.adminUsers(),
        api.adminContent(),
        api.adminCloudBackups(),
      ]);
      setOverview(overviewResult);
      setInvites(inviteResult.invites);
      setUsers(userResult.users);
      setContent(contentResult);
      setCloudAccounts(cloudResult.accounts);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读取管理数据失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    void load();
  }, [isAdmin]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
    } catch {
      setError(t("复制失败，请长按上方邀请码手动复制。"));
    }
  };

  const generate = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.adminCreateInvites(5);
      setNewCodes(result.codes);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "生成邀请码失败");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (code: string) => {
    if (
      busy ||
      !(await askConfirm({
        title: t("作废这个邀请码？"),
        message: `${code} ${t("将不能再用于注册。")}`,
        confirmLabel: t("作废"),
        destructive: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.adminRevokeInvite(code);
      setNewCodes((current) => current.filter((item) => item !== code));
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "作废失败");
    } finally {
      setBusy(false);
    }
  };

  const deleteTrace = async (id: string) => {
    if (
      busy ||
      !(await askConfirm({
        title: t("删除这条公开留痕？"),
        message: t("留痕、评论和互动会一起删除，节点为空时会一并移除。"),
        confirmLabel: t("删除"),
        destructive: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.adminDeleteTrace(id);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除失败");
    } finally {
      setBusy(false);
    }
  };

  const deleteRecord = async (id: string) => {
    if (
      busy ||
      !(await askConfirm({
        title: t("删除这条公开记录？"),
        message: t("只会删除公开主页上的这条记录，本机 Moment 不会被删除。"),
        confirmLabel: t("删除"),
        destructive: true,
      }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.adminDeleteRecord(id);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除失败");
    } finally {
      setBusy(false);
    }
  };

  const downloadBackup = async (accountId: string) => {
    if (busy) return;
    if (
      !(await askConfirm({
        title: t("下载最新云端备份？"),
        message: t("备份包含该账号的工作区数据，请妥善保管，不要公开转发。"),
        confirmLabel: t("下载"),
      }))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const blob = await api.adminDownloadCloudBackup(accountId);
      await saveBlob(blob, `routeflow-${accountId}.json`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "下载云端备份失败");
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rf-app rf-travel-app rf-admin-app">
        <div className="rf-admin">
          <header className="rf-admin__head">
            <button
              type="button"
              className="rf-travel-round rf-travel-round--glass"
              onClick={() => navigate("/settings")}
              aria-label={t("返回")}
            >
              <Icon name="chevronLeft" size={19} />
            </button>
            <span>{t("管理后台")}</span>
            <span className="rf-admin__head-space" />
          </header>
          <section className="rf-admin__guard">
            <span>
              <Icon name="shield" size={26} />
            </span>
            <h1>{t("需要管理员权限")}</h1>
            <p>{t("当前账号不是管理员。")}</p>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="rf-app rf-travel-app rf-admin-app">
      <div className="rf-admin">
        <header className="rf-admin__head">
          <button
            type="button"
            className="rf-travel-round rf-travel-round--glass"
            onClick={() => navigate("/settings")}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={19} />
          </button>
          <span>{t("管理后台")}</span>
          <span className="rf-admin__head-space" />
        </header>

        <div className="rf-admin__title">
          <span className="rf-admin__eyebrow">RouteFlow · Creator</span>
          <h1>{t("管理后台")}</h1>
          <p>{t("邀请码、账号与公开内容")}</p>
        </div>

        <div className="rf-admin__stats">
          <div>
            <strong>{overview?.accounts ?? "—"}</strong>
            <span>{t("账号")}</span>
          </div>
          <div>
            <strong>{overview?.invitesUnused ?? "—"}</strong>
            <span>{t("未用邀请码")}</span>
          </div>
          <div>
            <strong>{overview?.traces ?? "—"}</strong>
            <span>{t("公开留痕")}</span>
          </div>
          <div>
            <strong>{overview?.records ?? "—"}</strong>
            <span>{t("公开记录")}</span>
          </div>
        </div>

        <div className="rf-admin__tabs" role="tablist" aria-label={t("管理内容")}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "invites"}
            className={tab === "invites" ? "is-active" : ""}
            onClick={() => setTab("invites")}
          >
            {t("邀请码")}
            <span>{unusedCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "users"}
            className={tab === "users" ? "is-active" : ""}
            onClick={() => setTab("users")}
          >
            {t("用户")}
            <span>{users.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "content"}
            className={tab === "content" ? "is-active" : ""}
            onClick={() => setTab("content")}
          >
            {t("公开内容")}
            <span>{(content?.traces.length ?? 0) + (content?.records.length ?? 0)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "cloud"}
            className={tab === "cloud" ? "is-active" : ""}
            onClick={() => setTab("cloud")}
          >
            {t("云端")}
            <span>{cloudAccounts.length}</span>
          </button>
        </div>

        {error && <p className="rf-admin__error">{error}</p>}

        {loading ? (
          <div className="rf-admin__loading">
            <span className="rf-admin__spinner" aria-hidden="true" />
            <p>{t("正在读取管理数据…")}</p>
          </div>
        ) : tab === "invites" ? (
          <section className="rf-admin__panel">
            <div className="rf-admin__panel-actions">
              <button
                type="button"
                className="rf-admin__primary"
                onClick={() => void generate()}
                disabled={busy}
              >
                <Icon name="plus" size={17} />
                {busy ? t("生成中…") : t("生成 5 个邀请码")}
              </button>
            </div>

            {newCodes.length > 0 && (
              <div className="rf-admin__new-codes">
                <span>{t("刚刚生成")}</span>
                <div>
                  {newCodes.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => void copy(code)}
                      title={t("复制邀请码")}
                    >
                      {code}
                      <Icon
                        name={copied === code ? "check" : "clipboard"}
                        size={13}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="rf-admin__list">
              {invites.length === 0 ? (
                <p className="rf-admin__empty">{t("还没有邀请码。")}</p>
              ) : (
                invites.map((invite) => (
                  <article key={invite.code} className="rf-admin__invite">
                    <div>
                      <strong>{invite.code}</strong>
                      <small>
                        {invite.usedAt
                          ? `${t("已被")} @${invite.usedBy?.username ?? ""} ${t("使用")}`
                          : t("未使用")}
                        {" · "}
                        {formatDate(invite.createdAt)}
                      </small>
                    </div>
                    {!invite.usedAt && (
                      <button
                        type="button"
                        onClick={() => void revoke(invite.code)}
                        disabled={busy}
                      >
                        {t("作废")}
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        ) : tab === "users" ? (
          <section className="rf-admin__panel">
            <div className="rf-admin__list">
              {users.length === 0 ? (
                <p className="rf-admin__empty">{t("还没有注册用户。")}</p>
              ) : (
                users.map((user) => (
                  <article
                    key={user.id}
                    className="rf-admin__user rf-admin__user--detail"
                  >
                    <span className="rf-admin__avatar">
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" />
                      ) : (
                        (user.displayName || user.username).slice(0, 1)
                      )}
                    </span>
                    <div>
                      <strong>
                        {user.displayName}
                        {user.isAdmin && <em>{t("管理员")}</em>}
                      </strong>
                      <small>
                        @{user.username} · UID {user.uid} · Lv.{user.level}
                      </small>
                      {user.bio && (
                        <p className="rf-admin__user-bio">{user.bio}</p>
                      )}
                      <div className="rf-admin__user-stats">
                        <span>
                          <strong>{user.traceCount}</strong>
                          {t("留痕")}
                        </span>
                        <span>
                          <strong>{user.commentCount}</strong>
                          {t("评论")}
                        </span>
                        <span>
                          <strong>{user.recordCount}</strong>
                          {t("公开记录")}
                        </span>
                        <span>
                          <strong>{user.sessionCount}</strong>
                          {t("有效会话")}
                        </span>
                      </div>
                      <div className="rf-admin__user-meta">
                        <span>
                          {t("注册")} {formatDate(user.createdAt)}
                        </span>
                        <span>
                          {t("最后登录")}{" "}
                          {user.lastLoginAt
                            ? formatDate(user.lastLoginAt)
                            : t("暂无记录")}
                        </span>
                        {user.sessionExpiresAt && (
                          <span>
                            {t("会话有效至")}{" "}
                            {formatDate(user.sessionExpiresAt)}
                          </span>
                        )}
                        {user.inviteCode && (
                          <span>
                            {t("邀请码")} {user.inviteCode}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        ) : tab === "content" ? (
          <section className="rf-admin__panel">
            <div className="rf-admin__section-title">
              <h2>{t("公开留痕")}</h2>
              <span>{content?.traces.length ?? 0}</span>
            </div>
            <div className="rf-admin__list">
              {(content?.traces.length ?? 0) === 0 ? (
                <p className="rf-admin__empty">{t("还没有公开留痕。")}</p>
              ) : (
                content?.traces.map((trace) => (
                  <article key={trace.id} className="rf-admin__content-row">
                    <div>
                      <strong>{trace.authorName}</strong>
                      <p>{trace.content}</p>
                      <small>{formatDate(trace.publishedAt)}</small>
                    </div>
                    <button
                      type="button"
                      className="rf-admin__danger"
                      onClick={() => void deleteTrace(trace.id)}
                      disabled={busy}
                    >
                      {t("删除")}
                    </button>
                  </article>
                ))
              )}
            </div>

            <div className="rf-admin__section-title">
              <h2>{t("公开记录")}</h2>
              <span>{content?.records.length ?? 0}</span>
            </div>
            <div className="rf-admin__list">
              {(content?.records.length ?? 0) === 0 ? (
                <p className="rf-admin__empty">{t("还没有公开记录。")}</p>
              ) : (
                content?.records.map((record) => (
                  <article key={record.id} className="rf-admin__content-row">
                    {record.coverUrl && (
                      <img src={record.coverUrl} alt="" loading="lazy" />
                    )}
                    <div>
                      <strong>{record.placeName || t("旅行记录")}</strong>
                      <p>{record.text}</p>
                      <small>{formatDate(record.occurredAt)}</small>
                    </div>
                    <button
                      type="button"
                      className="rf-admin__danger"
                      onClick={() => void deleteRecord(record.id)}
                      disabled={busy}
                    >
                      {t("删除")}
                    </button>
                  </article>
                ))
              )}
            </div>
          </section>
        ) : (
          <section className="rf-admin__panel">
            <div className="rf-admin__section-title">
              <h2>{t("云端备份")}</h2>
              <span>{cloudAccounts.length}</span>
            </div>
            <p className="rf-admin__cloud-note">
              {t("按账号统计云端工作区备份。备份只包含工作区数据，不包含密码哈希。")}
            </p>
            <div className="rf-admin__list">
              {cloudAccounts.length === 0 ? (
                <p className="rf-admin__empty">{t("还没有云端备份。")}</p>
              ) : (
                cloudAccounts.map((backup) => {
                  const owner = users.find(
                    (user) => user.id === backup.accountId,
                  );
                  return (
                    <article
                      key={`${backup.role}-${backup.accountId}`}
                      className="rf-admin__cloud-row"
                    >
                      <div>
                        <strong>
                          {owner?.displayName || backup.accountId}
                          {owner?.isAdmin && <em>{t("管理员")}</em>}
                        </strong>
                        <small>
                          {backup.role === "admin" ? t("管理员") : t("用户")}
                          {" · "}
                          {backup.count} {t("份备份")}
                          {backup.latest
                            ? ` · ${formatDate(backup.latest.createdAt)} · ${formatBytes(backup.latest.bytes)}`
                            : ""}
                        </small>
                        <code>{backup.accountId}</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void downloadBackup(backup.accountId)}
                        disabled={busy || !backup.latest}
                      >
                        {t("下载最新")}
                      </button>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
