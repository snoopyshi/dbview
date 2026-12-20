import { useEffect, useState } from "react";
import { getMcpInfo, setMcpEnabled, type McpInfo } from "../api";
import { mcpStatusText } from "../mcpStatus";

type McpInfoDialogProps = {
  onClose: () => void;
};

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function McpInfoDialog({ onClose }: McpInfoDialogProps) {
  const [info, setInfo] = useState<McpInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"url" | "token" | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void getMcpInfo()
      .then((next) => {
        if (!alive) return;
        setInfo(next);
        setError(null);
      })
      .catch((caught) => {
        if (!alive) return;
        setInfo(null);
        setError(caught instanceof Error ? caught.message : String(caught));
      });
    return () => {
      alive = false;
    };
  }, []);

  async function handleCopy(kind: "url" | "token", value: string) {
    const ok = await copyText(value);
    setCopied(ok ? kind : null);
    if (!ok) {
      setError("无法复制到剪贴板，请手动选中后复制。");
    }
  }

  async function handleToggle(enabled: boolean) {
    setSaving(true);
    try {
      const next = await setMcpEnabled(enabled);
      setInfo(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      try {
        setInfo(await getMcpInfo());
      } catch {
        // Keep the previous switch state if status cannot be reloaded.
      }
    } finally {
      setSaving(false);
    }
  }

  const status = info ? mcpStatusText(info) : null;

  return (
    <div className="overlay" role="presentation" onClick={onClose}>
      <div
        className="dialog mcp-dialog"
        role="dialog"
        aria-labelledby="mcp-info-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <div className="dialog-title" id="mcp-info-title">
            本机 MCP
          </div>
          <div className="dialog-sub">把地址和令牌填进 Cursor。令牌只保存在本机，不要发给别人。</div>
        </div>
        <div className="dialog-body">
          {error ? <div className="banner banner-danger">{error}</div> : null}
          <label className="check-row">
            <input
              type="checkbox"
              checked={info?.enabled ?? true}
              disabled={!info || saving}
              onChange={(event) => void handleToggle(event.target.checked)}
            />
            <span>启用本机 MCP</span>
          </label>
          {status ? <div className="dialog-sub">{status}</div> : null}
          <div className="field">
            <label htmlFor="mcp-url">地址</label>
            <div className="mcp-copy-row">
              <input id="mcp-url" readOnly value={info?.url ?? ""} />
              <button
                type="button"
                className="btn btn-compact"
                disabled={!info?.url}
                onClick={() => info && void handleCopy("url", info.url)}
              >
                {copied === "url" ? "已复制" : "复制"}
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="mcp-token">令牌</label>
            <div className="mcp-copy-row">
              <input id="mcp-token" readOnly value={info?.token ?? ""} />
              <button
                type="button"
                className="btn btn-compact"
                disabled={!info?.token}
                onClick={() => info && void handleCopy("token", info.token)}
              >
                {copied === "token" ? "已复制" : "复制"}
              </button>
            </div>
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
