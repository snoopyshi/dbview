type SqlConsoleProps = {
  sql: string;
  connected: boolean;
  sessionLabel: string;
  onSqlChange: (value: string) => void;
  onExecute: () => void;
};

export function SqlConsole({
  sql,
  connected,
  sessionLabel,
  onSqlChange,
  onExecute,
}: SqlConsoleProps) {
  return (
    <section className="sql-pane">
      <div className="toolbar">
        <div className="toolbar-left">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onExecute}
            disabled={!connected || !sql.trim()}
          >
            执行
          </button>
          <span className={`session-pill${connected ? "" : " offline"}`}>
            {connected ? <span className="session-dot" /> : null}
            {sessionLabel}
          </span>
        </div>
        <span className="hint">有选区执行选区 · 否则全文</span>
      </div>
      <textarea
        className={`sql-editor${connected ? "" : " placeholder-mode"}`}
        value={sql}
        onChange={(e) => onSqlChange(e.target.value)}
        spellCheck={false}
        placeholder="-- 打开连接后在此编写 SQL"
      />
    </section>
  );
}
