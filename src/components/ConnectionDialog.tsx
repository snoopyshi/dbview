import { useRef, useState } from "react";
import type { Connection, ConnectionDraft } from "../types";
import { ErrorBanner } from "./ErrorBanner";

type TestStatus =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "success" }
  | { kind: "failure"; message: string };

type ConnectionDialogProps = {
  initial?: Connection | null;
  onClose: () => void;
  onSave: (draft: ConnectionDraft) => Promise<void>;
  onTest: (draft: ConnectionDraft) => Promise<void>;
};

export function ConnectionDialog({
  initial,
  onClose,
  onSave,
  onTest,
}: ConnectionDialogProps) {
  const editing = Boolean(initial);
  const [name, setName] = useState(initial?.name ?? "local-mysql");
  const [host, setHost] = useState(initial?.host ?? "127.0.0.1");
  const [port, setPort] = useState(String(initial?.port ?? 3306));
  const [database, setDatabase] = useState(initial?.database ?? "");
  const [username, setUsername] = useState(initial?.username ?? "root");
  const [password, setPassword] = useState("");
  const [ssl, setSsl] = useState(initial?.ssl ?? false);
  const [testStatus, setTestStatus] = useState<TestStatus>({ kind: "idle" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const testGenerationRef = useRef(0);

  function currentDraft(): ConnectionDraft {
    return {
      id: initial?.id,
      name,
      host,
      port: Number(port) || 3306,
      database,
      username,
      ssl,
      password,
    };
  }

  async function handleTest() {
    const generation = ++testGenerationRef.current;
    setTestStatus({ kind: "testing" });
    try {
      await onTest(currentDraft());
      if (generation !== testGenerationRef.current) {
        return;
      }
      setTestStatus({ kind: "success" });
    } catch (error) {
      if (generation !== testGenerationRef.current) {
        return;
      }
      setTestStatus({
        kind: "failure",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  function cancelTest() {
    if (testStatus.kind !== "testing") {
      return;
    }
    testGenerationRef.current += 1;
    setTestStatus({ kind: "idle" });
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(currentDraft());
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="overlay" role="presentation" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-labelledby="conn-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <div className="dialog-title" id="conn-dialog-title">
            {editing ? "编辑连接" : "新建连接"}
          </div>
          <div className="dialog-sub">
            密码保存在本机，不会出现在连接列表
            {editing ? "。密码留空则保持原密码" : ""}
          </div>
        </div>

        <div className="dialog-body">
          {testStatus.kind === "success" ? (
            <div className="banner banner-success">连接成功</div>
          ) : null}
          {testStatus.kind === "failure" ? (
            <ErrorBanner message={testStatus.message} className="banner banner-danger" />
          ) : null}
          {saveError ? <div className="banner banner-danger">{saveError}</div> : null}

          <div className="field">
            <label htmlFor="conn-name">名称</label>
            <input id="conn-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="field-grid">
            <div className="field">
              <label htmlFor="conn-host">主机</label>
              <input id="conn-host" value={host} onChange={(e) => setHost(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="conn-port">端口</label>
              <input id="conn-port" value={port} onChange={(e) => setPort(e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label htmlFor="conn-db">默认数据库</label>
            <input
              id="conn-db"
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
            />
          </div>

          <div className="field-grid">
            <div className="field">
              <label htmlFor="conn-user">用户名</label>
              <input
                id="conn-user"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="conn-pass">密码</label>
              <input
                id="conn-pass"
                type="password"
                value={password}
                placeholder={editing ? "留空则不修改" : ""}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          <label className="check-row">
            <input
              type="checkbox"
              checked={ssl}
              onChange={(e) => setSsl(e.target.checked)}
            />
            <span>使用 SSL</span>
          </label>
        </div>

        <div className="dialog-foot">
          {testStatus.kind === "testing" ? (
            <div className="dialog-test-actions">
              <button type="button" className="btn btn-outline" disabled>
                测试中…
              </button>
              <button type="button" className="btn btn-outline" onClick={cancelTest}>
                终止
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void handleTest()}
            >
              测试连接
            </button>
          )}
          <div className="dialog-foot-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
