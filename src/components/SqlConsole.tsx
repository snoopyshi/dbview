import { useRef, useState } from "react";

type SqlConsoleProps = {
  sql: string;
  connected: boolean;
  connecting: boolean;
  executing: boolean;
  sessionLabel: string;
  onSqlChange: (value: string) => void;
  onExecute: (sql: string) => void;
  onCancelConnecting?: () => void;
};

export function SqlConsole({
  sql,
  connected,
  connecting,
  executing,
  sessionLabel,
  onSqlChange,
  onExecute,
  onCancelConnecting,
}: SqlConsoleProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const selectionRef = useRef({ start: 0, end: 0 });
  const [hasSelection, setHasSelection] = useState(false);

  function captureSelection() {
    const el = textareaRef.current;
    if (!el) return;
    selectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
    setHasSelection(el.selectionStart !== el.selectionEnd);
  }

  function sqlToRun() {
    const { start, end } = selectionRef.current;
    if (start !== end) {
      const from = Math.min(start, end);
      const to = Math.max(start, end);
      return sql.slice(from, to);
    }
    return sql;
  }

  const runnable = sqlToRun().trim().length > 0;

  return (
    <section className="sql-pane">
      <div className="toolbar">
        <div className="toolbar-left">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onExecute(sqlToRun())}
            disabled={!connected || executing || !runnable}
          >
            执行
          </button>
          <span
            className={`session-pill${connecting ? " connecting" : connected ? "" : " offline"}`}
          >
            {connecting ? (
              <span className="spinner spinner-sm" aria-hidden />
            ) : connected ? (
              <span className="session-dot" />
            ) : null}
            {sessionLabel}
          </span>
          {connecting ? (
            <button
              type="button"
              className="btn btn-outline btn-compact"
              onClick={onCancelConnecting}
            >
              终止
            </button>
          ) : null}
        </div>
        <span className="hint">{hasSelection ? "将执行选区" : "有选区执行选区 · 否则全文"}</span>
      </div>
      <textarea
        ref={textareaRef}
        className={`sql-editor${connected ? "" : " placeholder-mode"}`}
        value={sql}
        onChange={(e) => {
          onSqlChange(e.target.value);
          selectionRef.current = { start: 0, end: 0 };
          setHasSelection(false);
        }}
        onSelect={captureSelection}
        onKeyUp={captureSelection}
        onMouseUp={captureSelection}
        onBlur={captureSelection}
        spellCheck={false}
        placeholder="-- 打开连接后在此编写 SQL"
      />
    </section>
  );
}
