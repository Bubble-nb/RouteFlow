import { useNavigate } from "react-router-dom";

import { Icon, type IconName } from "../components/Icon";
import { useT } from "../lib/i18n";

const OPTIONS: {
  key: string;
  description: string;
  icon: IconName;
  path: string;
}[] = [
  {
    key: "上传攻略或截图",
    description: "Markdown、文本、XMind、FreeMind、OPML 或图片",
    icon: "upload",
    path: "/import?mode=file",
  },
  {
    key: "粘贴旅行计划",
    description: "直接粘贴文字，由 AI 或本地解析整理成多日行程",
    icon: "clipboard",
    path: "/import?mode=text",
  },
  {
    key: "手动新建",
    description: "先选择城市和日期，再逐站添加地点",
    icon: "pen",
    path: "/new/manual",
  },
];

export default function CreatePage() {
  const navigate = useNavigate();
  const t = useT();

  return (
    <div className="rf-app">
      <div className="rf-create">
        <span className="rf-create__eyebrow">RouteFlow</span>
        <h1>{t("新建行程")}</h1>
        <p className="rf-create__lead">
          {t("从一份攻略、一张截图，或一个空白行程开始。")}
        </p>

        <div className="rf-create-list">
          {OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className="rf-create-card"
              onClick={() =>
                navigate(option.path, {
                  viewTransition: true,
                  flushSync: true,
                })
              }
            >
              <span className="rf-create-card__icon">
                <Icon name={option.icon} size={22} />
              </span>
              <span className="rf-create-card__text">
                <strong>{t(option.key)}</strong>
                <span>{t(option.description)}</span>
              </span>
              <Icon name="chevronRight" size={17} className="rf-chev" />
            </button>
          ))}
        </div>

      </div>
    </div>
  );
}
