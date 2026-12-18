import { useEffect, useMemo, useState } from "react";
import { cssFontFamily, MAX_EDITOR_FONT_SIZE, MIN_EDITOR_FONT_SIZE } from "../editor/editorFont";
import { listSystemFonts } from "../api";
import type { EditorSettings, SystemFont } from "../types";

type EditorFontDialogProps = {
  value: EditorSettings;
  onChange: (next: EditorSettings) => void;
  onClose: () => void;
};

function isDesktopOnly(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("桌面窗口");
}

export function EditorFontDialog({ value, onChange, onClose }: EditorFontDialogProps) {
  const [fonts, setFonts] = useState<SystemFont[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let alive = true;
    void listSystemFonts()
      .then((next) => {
        if (!alive) return;
        setFonts(next);
        setError(null);
      })
      .catch((caught) => {
        if (!alive) return;
        setFonts([]);
        setError(isDesktopOnly(caught) ? "请在 DBView 桌面窗口中读取已安装字体。字号仍可调整。" : caught instanceof Error ? caught.message : String(caught));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const query = filter.trim().toLowerCase();
  const visible = useMemo(() => {
    const matched = fonts.filter((font) => !query || font.family.toLowerCase().includes(query));
    const current = value.editorFontFamily.trim();
    if (current && !matched.some((font) => font.family === current)) {
      return [{ family: current, monospace: false }, ...matched];
    }
    return matched;
  }, [fonts, query, value.editorFontFamily]);

  const monospace = visible.filter((font) => font.monospace);
  const proportional = visible.filter((font) => !font.monospace);

  function setFamily(editorFontFamily: string) {
    onChange({ ...value, editorFontFamily });
  }

  function setSize(raw: number) {
    if (!Number.isFinite(raw)) return;
    const editorFontSize = Math.min(MAX_EDITOR_FONT_SIZE, Math.max(MIN_EDITOR_FONT_SIZE, Math.round(raw)));
    onChange({ ...value, editorFontSize });
  }

  return (
    <div className="overlay" role="presentation" onClick={onClose}>
      <div
        className="dialog font-dialog"
        role="dialog"
        aria-labelledby="editor-font-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <div className="dialog-title" id="editor-font-title">
            编辑器字体
          </div>
          <div className="dialog-sub">立即作用于所有 SQL 标签，并保存到本机设置。</div>
        </div>
        <div className="dialog-body">
          <div className="field">
            <label htmlFor="editor-font-filter">字体</label>
            <input
              id="editor-font-filter"
              value={filter}
              placeholder="筛选已安装字体"
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
          <select
            className="font-select"
            size={10}
            aria-label="编辑器字体"
            value={value.editorFontFamily}
            onChange={(event) => setFamily(event.target.value)}
          >
            <option value="">默认等宽</option>
            {monospace.length > 0 ? (
              <optgroup label="等宽">
                {monospace.map((font) => (
                  <option key={`mono-${font.family}`} value={font.family}>
                    {font.family}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {proportional.length > 0 ? (
              <optgroup label="其他">
                {proportional.map((font) => (
                  <option key={`other-${font.family}`} value={font.family}>
                    {font.family}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          {loading ? <div className="dialog-sub">正在读取系统字体…</div> : null}
          {error ? <div className="banner banner-danger">{error}</div> : null}
          {!loading && !error && fonts.length === 0 ? (
            <div className="dialog-sub">没有枚举到已安装字体，仍可使用默认等宽。</div>
          ) : null}
          <div className="field">
            <label htmlFor="editor-font-size">字号 {value.editorFontSize}</label>
            <input
              id="editor-font-size"
              type="range"
              min={MIN_EDITOR_FONT_SIZE}
              max={MAX_EDITOR_FONT_SIZE}
              step={1}
              value={value.editorFontSize}
              onChange={(event) => setSize(Number(event.target.value))}
            />
          </div>
          <div className="field font-size-field">
            <label htmlFor="editor-font-size-px">像素</label>
            <input
              id="editor-font-size-px"
              type="number"
              min={MIN_EDITOR_FONT_SIZE}
              max={MAX_EDITOR_FONT_SIZE}
              value={value.editorFontSize}
              onChange={(event) => setSize(Number(event.target.value))}
            />
          </div>
          <div
            className="font-preview"
            style={{
              fontFamily: cssFontFamily(value.editorFontFamily),
              fontSize: `${value.editorFontSize}px`,
            }}
          >
            SELECT id, email FROM users;
          </div>
        </div>
        <div className="dialog-foot">
          <div className="dialog-foot-right">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
