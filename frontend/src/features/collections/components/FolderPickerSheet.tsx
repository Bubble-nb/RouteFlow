import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type { Folder, FolderType } from "../../../database/types";
import { useFocusTrap } from "../../../lib/useFocusTrap";
import { useSheetDismiss } from "../../../lib/useSheetDismiss";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import { useHardwareBack } from "../../../lib/useHardwareBack";
import { folderRepository } from "../repositories/folderRepository";

interface FolderPickerSheetProps {
  open: boolean;
  type: FolderType;
  selectedId?: string | null;
  title?: string;
  onClose: () => void;
  onSelect: (folder: Folder) => void;
}

export function FolderPickerSheet({
  open,
  type,
  selectedId,
  title,
  onClose,
  onSelect,
}: FolderPickerSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [recentId, setRecentId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { closing, dismiss } = useSheetDismiss(open, onClose);
  useFocusTrap(open, sheetRef, { onEscape: dismiss });
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing });
  useHardwareBack(open, dismiss, 140);

  useEffect(() => {
    if (!open) return;
    setCreating(false);
    setName("");
    setError(null);
    void Promise.all([
      folderRepository.list(type),
      folderRepository.getRecent(type),
    ])
      .then(([list, recent]) => {
        setFolders(list);
        setRecentId(recent?.id ?? null);
      })
      .catch(() => setError("读取收藏文件夹失败。"));
  }, [open, type]);

  if (!open) return null;

  const create = async () => {
    if (!name.trim()) return;
    try {
      const folder = await folderRepository.create(type, name);
      setFolders((current) => [...current, folder]);
      setCreating(false);
      setName("");
      onSelect(folder);
      dismiss();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message === "FOLDER_NAME_DUPLICATE"
          ? "已经有同名文件夹。"
          : "无法创建文件夹。",
      );
    }
  };

  const recent = folders.find((folder) => folder.id === recentId) ?? null;
  const defaultFolder = folders.find((folder) => folder.isDefault) ?? null;
  const others = folders.filter(
    (folder) => !folder.isDefault && folder.id !== recent?.id,
  );

  const renderFolder = (folder: Folder) => (
    <button
      type="button"
      key={folder.id}
      className={`rf-folder-option ${folder.id === selectedId ? "is-selected" : ""}`}
      onClick={() => {
        onSelect(folder);
        dismiss();
      }}
    >
      <span className="rf-folder-option__icon">
        <Icon name={type === "PLACE_COLLECTION" ? "folder" : "book"} size={18} />
      </span>
      <span className="rf-folder-option__text">
        <strong>{folder.name}</strong>
        <small>
          {folder.isDefault
            ? type === "PLACE_COLLECTION"
              ? "系统默认地点收藏"
              : "系统默认旅程收藏"
            : folder.id === recent?.id
              ? "最近使用"
              : "自定义文件夹"}
        </small>
      </span>
      {folder.id === selectedId && <Icon name="check" size={18} />}
    </button>
  );

  return createPortal(
    <div className={`rf-folder-picker ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label={title ?? "选择文件夹"}>
      <button type="button" className="rf-folder-picker__scrim" onClick={dismiss} aria-label="关闭" />
      <div className="rf-folder-picker__sheet" ref={sheetRef}>
        <div className="rf-folder-picker__handle" data-sheet-handle aria-hidden="true" />
        <header data-sheet-drag-zone>
          <div>
            <h2>{title ?? "保存到"}</h2>
            <p>{type === "PLACE_COLLECTION" ? "地点收藏" : "旅程收藏录"}</p>
          </div>
          <button type="button" onClick={dismiss} aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="rf-folder-picker__list">
          {recent && recent.id !== defaultFolder?.id && (
            <div className="rf-folder-picker__group">
              <span>最近使用</span>
              {renderFolder(recent)}
            </div>
          )}
          {defaultFolder && (
            <div className="rf-folder-picker__group">
              <span>默认</span>
              {renderFolder(defaultFolder)}
            </div>
          )}
          {others.length > 0 && (
            <div className="rf-folder-picker__group">
              <span>其他文件夹</span>
              {others.map(renderFolder)}
            </div>
          )}
          {folders.length === 0 && <p className="rf-folder-picker__empty">还没有可用文件夹。</p>}
        </div>

        {creating ? (
          <div className="rf-folder-picker__create">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="文件夹名称"
              maxLength={60}
              autoFocus
            />
            <button type="button" onClick={() => void create()}>创建并保存到</button>
            <button type="button" onClick={dismiss}>取消</button>
          </div>
        ) : (
          <button type="button" className="rf-folder-picker__new" onClick={() => setCreating(true)}>
            <Icon name="plus" size={17} /> 新建文件夹
          </button>
        )}
        {error && <p className="rf-folder-picker__error">{error}</p>}
      </div>
    </div>,
    document.body,
  );
}
