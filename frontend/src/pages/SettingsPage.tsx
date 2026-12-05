import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";

import { Icon, type IconName } from "../components/Icon";
import { AuthSheet } from "../features/auth/AuthSheet";
import { useAuthStore } from "../features/auth/authStore";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { ProfileEditSheet } from "../features/profile/ProfileEditSheet";
import { saveBlob } from "../lib/deviceDownloads";
import { isoDate, totalStops } from "../lib/format";
import { useT } from "../lib/i18n";
import { TRAVEL_MODES } from "../lib/travelModes";
import { api, type CloudBackupStatus } from "../services/api";
import { storage } from "../services/storage";
import { createWorkspaceBackup, importWorkspaceBackup } from "../services/workspaceBackup";
import {
  useSettings,
  type Language,
  type MapStyle,
  type ThemeMode,
} from "../stores/settingsStore";
import type { Trip } from "../types/trip";

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

const THEMES: { value: ThemeMode; key: string }[] = [
  { value: "light", key: "浅色" },
  { value: "dark", key: "深色" },
  { value: "system", key: "自动" },
];

const LANGUAGES: { value: Language; key: string }[] = [
  { value: "zh", key: "中文" },
  { value: "en", key: "English" },
];

const MAP_STYLES: { value: MapStyle; key: string }[] = [
  { value: "normal", key: "标准彩色" },
  { value: "fresh", key: "清新彩色" },
];

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="rf-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "is-active" : ""}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`rf-switch ${checked ? "is-on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function IconTile({ name, tone }: { name: IconName; tone: string }) {
  return (
    <span className={`rf-settings__icon rf-settings__icon--${tone}`}>
      <Icon name={name} size={15} />
    </span>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="rf-settings__row">{children}</div>;
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo =
    (location.state as { from?: string } | null)?.from ?? "/";
  const t = useT();
  const askConfirm = useConfirm();
  const {
    theme,
    language,
    mapStyle,
    uiFont,
    reduceMotion,
    haptics,
    defaultTransport,
    showStats,
    setTheme,
    setLanguage,
    setMapStyle,
    setUiFont,
    setReduceMotion,
    setHaptics,
    setDefaultTransport,
    setShowStats,
  } = useSettings();

  const changeTheme = (next: ThemeMode) => {
    const doc = document as Document & {
      startViewTransition?: (update: () => void) => unknown;
    };
    if (reduceMotion || typeof doc.startViewTransition !== "function") {
      setTheme(next);
      return;
    }
    doc.startViewTransition(() => {
      flushSync(() => setTheme(next));
    });
  };

  const account = useAuthStore((state) => state.account);
  const logout = useAuthStore((state) => state.logout);
  const authBusy = useAuthStore((state) => state.busy);
  const [authOpen, setAuthOpen] = useState(false);
  const [authView, setAuthView] = useState<"account" | "delete">("account");
  const [profileOpen, setProfileOpen] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [storageUsage, setStorageUsage] = useState<string>("—");
  const [databaseStatus, setDatabaseStatus] = useState("initializing");
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [draftExists, setDraftExists] = useState(false);
  const [cloud, setCloud] = useState<CloudBackupStatus | null>(null);
  const [cloudBusy, setCloudBusy] = useState<"backup" | "restore" | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    storage
      .listTrips()
      .then((list) => {
        if (active) setTrips(list);
      })
      .catch(() => {
        if (active) setTrips([]);
      });
    Promise.all([
      storage.getLocalUser(),
      storage.storageEstimate(),
      storage.health(),
      storage.getPreferences(),
      storage.getCurrentDraft(),
    ])
      .then(([user, estimate, health, preferences, draft]) => {
        if (!active) return;
        setWorkspaceName(user?.displayName ?? "");
        setStorageUsage(formatBytes(estimate.usage));
        setDatabaseStatus(health.status);
        setLastBackupAt(preferences?.storage.lastBackupGeneratedAt ?? null);
        setDraftExists(Boolean(draft));
      })
      .catch(() => {
        if (active) setDatabaseStatus("error");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!account) {
      setCloud(null);
      return;
    }
    let active = true;
    api
      .cloudStatus()
      .then((status) => {
        if (active) setCloud(status);
      })
      .catch(() => {
        if (active) setCloud(null);
      });
    return () => {
      active = false;
    };
  }, [account?.id]);

  const refresh = async () => {
    setTrips(await storage.listTrips());
  };

  const exportTrips = async () => {
    try {
      const payload = await createWorkspaceBackup();
      const blob = new Blob([JSON.stringify(payload)], {
        type: "application/json",
      });
      const saved = await saveBlob(
        blob,
        `routeflow-backup-${isoDate(new Date())}.json`,
      );
      void storage.markBackupGenerated().catch(() => undefined);
      setLastBackupAt(new Date().toISOString());
      setToast(saved ? `${t("已导出到")} ${saved}` : t("已导出完整备份"));
    } catch {
      setToast(t("导出失败，请稍后再试"));
    }
  };

  const importTrips = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const result = await importWorkspaceBackup(await file.text());
      await refresh();
      const estimate = await storage.storageEstimate();
      setStorageUsage(formatBytes(estimate.usage));
      setToast(
        result.skipped > 0
          ? t("已导入，部分数据已跳过")
          : t("已导入完整备份"),
      );
    } catch {
      setToast(t("备份文件格式不正确"));
    }
  };

  const backupToCloud = async () => {
    if (!account) {
      setToast(t("请先登录"));
      return;
    }
    if (cloudBusy) return;
    setCloudBusy("backup");
    try {
      const payload = await createWorkspaceBackup();
      const blob = new Blob([JSON.stringify(payload)], {
        type: "application/json",
      });
      await api.uploadCloudBackup(blob);
      setCloud(await api.cloudStatus());
      void storage.markBackupGenerated().catch(() => undefined);
      setLastBackupAt(new Date().toISOString());
      setToast(t("已备份到云端"));
    } catch (caught) {
      setToast(caught instanceof Error ? caught.message : t("云端备份失败"));
    } finally {
      setCloudBusy(null);
    }
  };

  const restoreFromCloud = async () => {
    if (!cloud?.exists) {
      setToast(t("还没有云端备份"));
      return;
    }
    if (cloudBusy) return;
    if (
      !(await askConfirm({
        title: t("从云端恢复？"),
        message: t(
          "云端备份会合并到这台设备的当前账号，不会直接覆盖现有记录。",
        ),
        confirmLabel: t("恢复"),
      }))
    ) {
      return;
    }
    setCloudBusy("restore");
    try {
      const backup = await api.downloadCloudBackup();
      await importWorkspaceBackup(JSON.stringify(backup));
      setToast(t("已从云端恢复，正在刷新…"));
      window.setTimeout(() => window.location.reload(), 700);
    } catch (caught) {
      setToast(caught instanceof Error ? caught.message : t("云端恢复失败"));
      setCloudBusy(null);
    }
  };

  const clearTrips = async () => {
    if (
      !(await askConfirm({
        title: t("清空本机数据？"),
        message: t(
          "本机上的行程、Moment、照片、草稿和编辑历史都会被删除，此操作不可恢复。云端备份不会被删除。",
        ),
        confirmLabel: t("清空"),
        destructive: true,
      }))
    ) {
      return;
    }
    await storage.resetLocalData();
    await refresh();
    setDraftExists(false);
    const estimate = await storage.storageEstimate();
    setStorageUsage(formatBytes(estimate.usage));
    setToast(t("已清空本地数据"));
  };

  const stopCount = trips.reduce((sum, trip) => sum + totalStops(trip), 0);
  const tripUnit =
    language === "en" ? (trips.length === 1 ? "trip" : "trips") : `${t("条")}`;
  const placeUnit =
    language === "en" ? (stopCount === 1 ? "place" : "places") : `${t("个地点")}`;

  return (
    <div className="rf-app rf-settings-page">
      <div className="rf-settings">
        <header className="rf-settings__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate(returnTo, { viewTransition: true, flushSync: true })}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-settings__brand">RouteFlow</span>
          <span style={{ width: 40 }} />
        </header>

        <h1 className="rf-display rf-settings__title">{t("设置")}</h1>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("账号")}</p>
          <div className="rf-settings__card">
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={() => setProfileOpen(true)}
              disabled={!account}
            >
              <IconTile name="user" tone="blue" />
              <span className="rf-settings__label">{t("编辑个人资料")}</span>
              <span className="rf-settings__value">
                {account?.displayName || ""}
              </span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
            {account?.isAdmin && (
              <button
                type="button"
                className="rf-settings__row rf-settings__row--button"
                onClick={() => navigate("/admin")}
              >
                <IconTile name="shield" tone="purple" />
                <span className="rf-settings__label">{t("管理后台")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
            )}
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={() => void logout()}
              disabled={authBusy}
            >
              <IconTile name="logout" tone="gray" />
              <span className="rf-settings__label">{t("退出登录")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button rf-settings__row--danger"
              onClick={() => {
                setAuthView("delete");
                setAuthOpen(true);
              }}
            >
              <IconTile name="trash" tone="red" />
              <span className="rf-settings__label">{t("注销账号")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
          </div>
        </section>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("外观")}</p>
          <div className="rf-settings__card">
            <Row>
              <IconTile name="sun" tone="orange" />
              <span className="rf-settings__label">{t("主题")}</span>
              <Segmented
                value={theme}
                label={t("主题")}
                options={THEMES.map((item) => ({ value: item.value, label: t(item.key) }))}
                onChange={changeTheme}
              />
            </Row>
            <Row>
              <IconTile name="globe" tone="blue" />
              <span className="rf-settings__label">{t("语言")}</span>
              <Segmented
                value={language}
                label={t("语言")}
                options={LANGUAGES.map((item) => ({ value: item.value, label: t(item.key) }))}
                onChange={setLanguage}
              />
            </Row>
            <Row>
              <IconTile name="map" tone="green" />
              <span className="rf-settings__label">{t("地图样式")}</span>
              <Segmented
                value={mapStyle}
                label={t("地图样式")}
                options={MAP_STYLES.map((item) => ({ value: item.value, label: t(item.key) }))}
                onChange={setMapStyle}
              />
            </Row>
            <Row>
              <IconTile name="activity" tone="purple" />
              <span className="rf-settings__label">{t("减少动效")}</span>
              <Switch checked={reduceMotion} onChange={setReduceMotion} label={t("减少动效")} />
            </Row>
            <Row>
              <IconTile name="activity" tone="purple" />
              <span className="rf-settings__label">{t("触感反馈")}</span>
              <Switch checked={haptics} onChange={setHaptics} label={t("触感反馈")} />
            </Row>
          </div>
        </section>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("旅行")}</p>
          <div className="rf-settings__card">
            <Row>
              <IconTile name="walk" tone="blue" />
              <span className="rf-settings__label">{t("新行程默认")}</span>
              <Segmented
                value={defaultTransport}
                label={t("新行程默认")}
                options={TRAVEL_MODES.map((item) => ({
                  value: item.value,
                  label: t(item.shortKey),
                }))}
                onChange={setDefaultTransport}
              />
            </Row>
            <Row>
              <IconTile name="chart" tone="green" />
              <span className="rf-settings__label">{t("显示距离与耗时")}</span>
              <Switch checked={showStats} onChange={setShowStats} label={t("显示距离与耗时")} />
            </Row>
          </div>
        </section>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("云端备份")}</p>
          <div className="rf-settings__card">
            <Row>
              <IconTile name="globe" tone="blue" />
              <span className="rf-settings__label">{t("云端备份")}</span>
              <span className="rf-settings__value">
                {!account
                  ? t("登录后可用")
                  : cloud?.latest
                    ? `${cloud.role === "admin" ? t("管理员空间") : t("用户空间")} · ${formatBytes(cloud.latest.bytes)} · ${new Intl.DateTimeFormat("zh-CN", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(cloud.latest.createdAt))}`
                    : t("尚未备份")}
              </span>
            </Row>
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={() => void backupToCloud()}
              disabled={!account || cloudBusy !== null}
            >
              <IconTile name="upload" tone="green" />
              <span className="rf-settings__label">
                {cloudBusy === "backup" ? t("正在备份…") : t("备份到云端")}
              </span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={() => void restoreFromCloud()}
              disabled={!cloud?.exists || cloudBusy !== null}
            >
              <IconTile name="download" tone="blue" />
              <span className="rf-settings__label">
                {cloudBusy === "restore" ? t("正在恢复…") : t("从云端恢复")}
              </span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
          </div>
          <p className="rf-settings__note">
            {t("云端备份按管理员和普通用户分开存放在阿里云服务器；删除 App 不会删除云端数据。")}
          </p>
        </section>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("数据与隐私")}</p>
          <div className="rf-settings__card">
            <Row>
              <IconTile name="user" tone="blue" />
              <span className="rf-settings__label">{t("本地工作空间")}</span>
              <span className="rf-settings__value">
                {workspaceName || t("本机 · 无需登录")}
              </span>
            </Row>
            <Row>
              <IconTile name="activity" tone="gray" />
              <span className="rf-settings__label">{t("存储空间")}</span>
              <span className="rf-settings__value">
                {t("已用")} {storageUsage}
                {databaseStatus === "error" ? ` · ${t("数据库异常")}` : ""}
              </span>
            </Row>
            <Row>
              <IconTile name="map" tone="gray" />
              <span className="rf-settings__label">{t("本地行程")}</span>
              <span className="rf-settings__value">
                {trips.length} {tripUnit} · {stopCount} {placeUnit}
              </span>
            </Row>
            <Row>
              <IconTile name="clock" tone="blue" />
              <span className="rf-settings__label">{t("上次备份")}</span>
              <span className="rf-settings__value">
                {lastBackupAt
                  ? new Intl.DateTimeFormat("zh-CN", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    }).format(new Date(lastBackupAt))
                  : t("尚未备份")}
              </span>
            </Row>
            {draftExists && (
              <button
                type="button"
                className="rf-settings__row rf-settings__row--button"
                onClick={async () => {
                  await storage.clearDraft();
                  setDraftExists(false);
                  setToast(t("已清理未完成草稿"));
                }}
              >
                <IconTile name="file" tone="gray" />
                <span className="rf-settings__label">{t("清理未完成草稿")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
            )}
            <button type="button" className="rf-settings__row rf-settings__row--button" onClick={() => void exportTrips()}>
              <IconTile name="download" tone="blue" />
              <span className="rf-settings__label">{t("导出完整备份")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={() => importRef.current?.click()}
            >
              <IconTile name="upload" tone="green" />
              <span className="rf-settings__label">{t("导入完整备份")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button rf-settings__row--danger"
              onClick={() => void clearTrips()}
            >
              <IconTile name="trash" tone="red" />
              <span className="rf-settings__label">{t("清空本地数据")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
          </div>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => void importTrips(event)}
          />
          {databaseStatus === "error" && (
            <button
              type="button"
              className="rf-settings__row rf-settings__row--button"
              onClick={async () => {
                const health = await storage.health();
                setDatabaseStatus(health.status);
                setToast(
                  health.status === "ready" ? t("数据库已恢复") : t("数据库仍不可用"),
                );
              }}
            >
              <IconTile name="shield" tone="red" />
              <span className="rf-settings__label">{t("重试数据库")}</span>
              <Icon name="chevronRight" size={16} className="rf-chev" />
            </button>
          )}
        </section>

        <section className="rf-settings__group">
          <p className="rf-settings__group-label">{t("关于 RouteFlow")}</p>
          <div className="rf-settings__card">
            <Row>
              <IconTile name="info" tone="gray" />
              <span className="rf-settings__label">{t("版本")}</span>
              <span className="rf-settings__value">0.1.0</span>
            </Row>
            <Row>
              <IconTile name="type" tone="purple" />
              <span className="rf-settings__label">{t("界面字体")}</span>
              <Segmented
                value={uiFont}
                label={t("界面字体")}
                options={[
                  { value: "display", label: t("文楷") },
                  { value: "system", label: t("系统") },
                ]}
                onChange={setUiFont}
              />
            </Row>
            <Row>
              <IconTile name="map" tone="green" />
              <span className="rf-settings__label">{t("高德地图")}</span>
              <span className="rf-settings__value">AMap</span>
            </Row>
            <Row>
              <IconTile name="shield" tone="blue" />
              <span className="rf-settings__label rf-settings__label--wrap">
                {t("本地优先，所有行程保存在本设备，不会上传。")}
              </span>
            </Row>
          </div>
        </section>
      </div>

      <AuthSheet
        open={authOpen}
        initialView={authView}
        onClose={() => setAuthOpen(false)}
      />

      <ProfileEditSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
      />

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
