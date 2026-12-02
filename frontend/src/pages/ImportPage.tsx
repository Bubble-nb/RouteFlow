import { useEffect, useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { compressImage } from "../features/import/compressImage";
import {
  saveImportDraft,
  clearImportDraft,
  readImportDraft,
  type ImportDraftDocument,
} from "../features/import/importDraft";
import { useT } from "../lib/i18n";
import { ApiError, api } from "../services/api";
import { useSettings } from "../stores/settingsStore";

const FILE_SUFFIXES = [".md", ".markdown", ".txt", ".xmind", ".mm", ".opml"];
const IMAGE_SUFFIXES = [".jpg", ".jpeg", ".png", ".webp"];
const DEFAULT_LIMITS = {
  files: 10,
  fileMb: 20,
  totalMb: 50,
};

interface UploadLimits {
  files: number;
  fileBytes: number;
  totalBytes: number;
  fileMb: number;
  totalMb: number;
}

function toLimits(
  files = DEFAULT_LIMITS.files,
  fileMb = DEFAULT_LIMITS.fileMb,
  totalMb = DEFAULT_LIMITS.totalMb,
): UploadLimits {
  return {
    files,
    fileMb,
    totalMb,
    fileBytes: fileMb * 1024 * 1024,
    totalBytes: totalMb * 1024 * 1024,
  };
}

type ImportMode = "text" | "file" | "image";

interface SelectedImage {
  file: File;
  preview: string;
  originalSize: number;
}

function suffixOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
}

function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function friendlyError(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  if (caught instanceof Error) return caught.message;
  return "识别失败，请稍后再试";
}

function fileIcon(name: string) {
  const suffix = suffixOf(name);
  if (suffix === ".xmind" || suffix === ".mm" || suffix === ".opml") return "map" as const;
  return "file" as const;
}

export default function ImportPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();
  const language = useSettings((state) => state.language);
  const pastePlaceholder =
    language === "en"
      ? t("粘贴示例")
      : "Day 1\n09:00 钟楼\n09:40 回民街\n11:00 西安城墙永宁门\n\nDay 2\n09:30 陕西历史博物馆";
  const initialMode = searchParams.get("mode");
  const [hasDraft, setHasDraft] = useState(false);
  const [mode, setMode] = useState<ImportMode>(
    initialMode === "file" || initialMode === "image" ? initialMode : "text",
  );
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [city, setCity] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<"file" | "image" | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiVision, setAiVision] = useState<boolean | null>(null);
  const [limits, setLimits] = useState<UploadLimits>(() => toLimits());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHasDraft(Boolean(readImportDraft()));
  }, []);

  useEffect(() => {
    api
      .health()
      .then((health) => {
        setAiConfigured(health.aiConfigured);
        setAiVision(health.aiVisionConfigured);
        setLimits(
          toLimits(
            health.maxUploadFiles,
            health.maxFileSizeMb,
            health.maxUploadTotalMb,
          ),
        );
      })
      .catch(() => {
        setAiConfigured(null);
        setAiVision(null);
      });
  }, []);

  const changeMode = (next: ImportMode) => {
    setMode(next);
    setSearchParams({ mode: next }, { replace: true });
  };

  const totalSelectedBytes =
    files.reduce((sum, file) => sum + file.size, 0) +
    images.reduce((sum, image) => sum + image.file.size, 0);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setError(null);
    const next = [...files];
    for (const file of Array.from(incoming)) {
      if (!FILE_SUFFIXES.includes(suffixOf(file.name))) {
        setError("支持 Markdown/TXT、XMind/FreeMind/OPML");
        continue;
      }
      if (file.size > limits.fileBytes) {
        setError(`${file.name} 超过 ${limits.fileMb}MB`);
        continue;
      }
      if (next.some((item) => item.name === file.name && item.size === file.size)) continue;
      next.push(file);
    }
    if (next.length > limits.files) {
      setError(`一次最多选择 ${limits.files} 个文件`);
    }
    const total =
      next.reduce((sum, file) => sum + file.size, 0) +
      images.reduce((sum, image) => sum + image.file.size, 0);
    if (total > limits.totalBytes) {
      setError(`文件总大小不能超过 ${limits.totalMb}MB`);
      return;
    }
    setFiles(next.slice(0, limits.files));
  };

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
  };

  const addImages = async (incoming: FileList | null) => {
    if (!incoming) return;
    setError(null);
    setCompressing(true);
    const next = [...images];
    try {
      for (const file of Array.from(incoming)) {
        if (!IMAGE_SUFFIXES.includes(suffixOf(file.name))) {
          setError("支持 JPG / PNG / WebP 图片");
          continue;
        }
        if (file.size > limits.fileBytes) {
          setError(`${file.name} 超过 ${limits.fileMb}MB`);
          continue;
        }
        if (
          next.some(
            (item) => item.file.name === file.name && item.file.size === file.size,
          )
        ) {
          continue;
        }
        if (next.length >= limits.files) {
          setError(`一次最多选择 ${limits.files} 张图片`);
          break;
        }
        const compressed = await compressImage(file);
        const total =
          files.reduce((sum, item) => sum + item.size, 0) +
          next.reduce((sum, item) => sum + item.file.size, 0) +
          compressed.size;
        if (total > limits.totalBytes) {
          setError(`文件总大小不能超过 ${limits.totalMb}MB`);
          break;
        }
        next.push({
          file: compressed,
          preview: URL.createObjectURL(compressed),
          originalSize: file.size,
        });
      }
      setImages(next);
    } finally {
      setCompressing(false);
    }
  };

  const removeImage = (index: number) => {
    setImages((current) => {
      const target = current[index];
      if (target) URL.revokeObjectURL(target.preview);
      return current.filter((_, imageIndex) => imageIndex !== index);
    });
  };

  const allFiles = [...files, ...images.map((image) => image.file)];
  const hasContent = Boolean(text.trim() || allFiles.length > 0);
  const imageBlocked =
    images.length > 0 &&
    ((aiConfigured === false) || (aiConfigured === true && aiVision === false)) &&
    !text.trim() &&
    files.length === 0;

  const allowDrop = (kind: "file" | "image") => (event: ReactDragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(kind);
  };

  const leaveDrop = (event: ReactDragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(null);
  };

  const moveOrb = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const orb = event.currentTarget.querySelector<HTMLElement>(".rf-import__drop-halo");
    if (!orb) return;
    const rect = orb.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const nx = Math.max(-1, Math.min(1, (x / rect.width - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, (y / rect.height - 0.5) * 2));
    orb.style.setProperty("--orb-x", `${x}px`);
    orb.style.setProperty("--orb-y", `${y}px`);
    orb.style.setProperty("--orb-rx", `${(-ny * 10).toFixed(2)}deg`);
    orb.style.setProperty("--orb-ry", `${(nx * 12).toFixed(2)}deg`);
  };

  const resetOrb = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const orb = event.currentTarget.querySelector<HTMLElement>(".rf-import__drop-halo");
    if (!orb) return;
    orb.style.setProperty("--orb-rx", "0deg");
    orb.style.setProperty("--orb-ry", "0deg");
  };

  const dropFiles = (event: ReactDragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(null);
    addFiles(event.dataTransfer.files);
  };

  const dropImages = (event: ReactDragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(null);
    void addImages(event.dataTransfer.files);
  };

  const submit = async () => {
    if (!hasContent) {
      setError("请粘贴文字、选择文件或图片");
      return;
    }
    if (imageBlocked) {
      setError(
        aiConfigured === true
          ? "当前 AI 是文本模型，图片识别需要视觉模型；也可以先用文字或思维导图"
          : "图片识别需要配置 AI Key；也可以先用文字或思维导图",
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const plan = await api.extract({
        text: text.trim(),
        city: city.trim(),
        files: allFiles,
      });
      const typeMap: Record<string, ImportDraftDocument["type"]> = {
        markdown: "markdown",
        text: "text",
        xmind: "xmind",
        freemind: "freemind",
        opml: "opml",
        image: "image",
      };
      const documents: ImportDraftDocument[] = plan.documents.map((document) => ({
        name: document.name,
        type: typeMap[document.type] ?? "text",
        text: document.name === "粘贴文字" ? text.slice(0, 20_000) : null,
        size: document.size ?? null,
      }));
      clearImportDraft();
      saveImportDraft({ plan, city: city.trim(), documents });
      navigate("/import/confirm", { viewTransition: true, flushSync: true });
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rf-app">
      <div className="rf-import-page">
        <header className="rf-import-page__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => navigate(-1)}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-import-page__brand">RouteFlow</span>
          <span style={{ width: 40 }} />
        </header>

        <h1 className="rf-display rf-import-page__title">{t("导入行程")}</h1>

        {hasDraft && (
          <div className="rf-import-draft" role="status">
            <div>
              <strong>{t("有一份未完成的导入")}</strong>
              <span>{t("继续上次识别结果，或丢弃后重新开始。")}</span>
            </div>
            <button
              type="button"
              className="rf-import-draft__continue"
              onClick={() => navigate("/import/confirm")}
            >
              {t("继续")}
            </button>
            <button
              type="button"
              onClick={() => {
                clearImportDraft();
                setHasDraft(false);
              }}
            >
              {t("丢弃")}
            </button>
          </div>
        )}

        <div className="rf-import-mode" role="tablist" aria-label={t("导入方式")}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "text"}
            className={mode === "text" ? "is-active" : ""}
            onClick={() => changeMode("text")}
          >
            <Icon name="clipboard" size={16} />
            {t("文字")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "file"}
            className={mode === "file" ? "is-active" : ""}
            onClick={() => changeMode("file")}
          >
            <Icon name="file" size={16} />
            {t("文件")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "image"}
            className={mode === "image" ? "is-active" : ""}
            onClick={() => changeMode("image")}
          >
            <Icon name="photo" size={16} />
            {t("图片")}
          </button>
        </div>

        <label className="rf-field rf-import__city">
          <input
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder={t("目的地城市（可选）")}
            maxLength={50}
            aria-label={t("目的地城市（可选）")}
          />
        </label>

        <section className={`rf-import__upload-card rf-import__upload-card--${mode}`}>
        {mode === "text" && (
          <label className="rf-import__field rf-import__field--text">
            <span className="rf-import__label">{t("行程文字")}</span>
            <textarea
              className="rf-import__textarea"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={pastePlaceholder}
              maxLength={200_000}
            />
          </label>
        )}

        {mode === "file" && (
          <div className="rf-import__drop-wrap">
            <button
              type="button"
              className={`rf-import__drop ${dragging === "file" ? "is-dragging" : ""}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={allowDrop("file")}
              onDragEnter={allowDrop("file")}
              onDragLeave={leaveDrop}
              onDrop={dropFiles}
              onPointerMove={moveOrb}
              onPointerLeave={resetOrb}
            >
              <span className="rf-import__drop-halo rf-glass">
                <span className="rf-import__drop-orb">
                  <Icon name="upload" size={25} />
                </span>
              </span>
              <strong>{t("拖入文件，或点击选择")}</strong>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.txt,.xmind,.mm,.opml"
              multiple
              hidden
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            {files.length > 0 && (
              <ul className="rf-import__file-list">
                {files.map((file, index) => (
                  <li
                    key={`${file.name}-${file.size}-${file.lastModified}`}
                    className="rf-import__file-item"
                  >
                    <div className="rf-import__file-row">
                      <span className="rf-import__file-icon">
                        <Icon name={fileIcon(file.name)} size={17} />
                      </span>
                      <span className="rf-import__file-text">
                        <span className="rf-import__file-name">{file.name}</span>
                        <span className="rf-import__file-meta">
                          {suffixOf(file.name).replace(".", "").toUpperCase()} ·{" "}
                          {sizeLabel(file.size)}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="rf-import__file-remove"
                        onClick={() => removeFile(index)}
                        aria-label={t("移除文件")}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                    <div className={`rf-import__file-progress ${loading ? "is-busy" : ""}`}>
                      <span />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {mode === "image" && (
          <div className="rf-import__drop-wrap">
            <button
              type="button"
              className={`rf-import__drop ${dragging === "image" ? "is-dragging" : ""}`}
              onClick={() => imageRef.current?.click()}
              onDragOver={allowDrop("image")}
              onDragEnter={allowDrop("image")}
              onDragLeave={leaveDrop}
              onDrop={dropImages}
              onPointerMove={moveOrb}
              onPointerLeave={resetOrb}
            >
              <span className="rf-import__drop-halo rf-glass">
                <span className="rf-import__drop-orb">
                  <Icon name="upload" size={25} />
                </span>
              </span>
              <strong>{t("拖入截图，或点击选择")}</strong>
            </button>
            <input
              ref={imageRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              hidden
              onChange={(event) => {
                void addImages(event.target.files);
                event.target.value = "";
              }}
            />
            {compressing && (
              <div className="rf-import__file-progress is-busy">
                <span />
              </div>
            )}
            {images.length > 0 && (
              <div className="rf-import__images">
                {images.map((image, index) => (
                  <figure
                    className="rf-import__image"
                    key={`${image.file.name}-${image.file.size}`}
                  >
                    <img src={image.preview} alt={image.file.name} />
                    <button
                      type="button"
                      onClick={() => removeImage(index)}
                      aria-label={t("移除图片")}
                    >
                      <Icon name="close" size={13} />
                    </button>
                    <figcaption>{sizeLabel(image.file.size)}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        )}
        </section>

        {imageBlocked && (
          <p className="rf-note rf-note--danger">
            {aiConfigured === true
              ? t("当前 AI 是文本模型，图片识别需要视觉模型；也可以先用文字或思维导图。")
              : t("图片识别需要配置 AI Key；也可以先用文字或思维导图。")}
          </p>
        )}
        {error && <p className="rf-note rf-note--danger">{error}</p>}
        {totalSelectedBytes > limits.totalBytes && (
          <p className="rf-note rf-note--danger">
            {t("文件总大小不能超过 {n}MB").replace("{n}", String(limits.totalMb))}
          </p>
        )}
        {aiConfigured === true && (
          <p className="rf-import__privacy" role="note">
            {t("识别时会把文字或文件发送到已配置的 AI 服务；地点坐标由高德匹配，行程仍保存在本机。")}
          </p>
        )}

        <div className="rf-import__actions">
          <button
            type="button"
            className="rf-btn rf-import__cancel"
            onClick={() => navigate(-1)}
          >
            {t("取消")}
          </button>
          <button
            type="button"
            className="rf-btn rf-btn--primary rf-import__submit"
            disabled={loading || compressing || !hasContent || imageBlocked}
            onClick={() => void submit()}
          >
            {loading ? t("识别中…") : compressing ? t("压缩中…") : t("开始识别")}
          </button>
        </div>

      </div>
    </div>
  );
}
