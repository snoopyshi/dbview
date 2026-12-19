import type { QueryHistoryEntry } from "../types";

type HistoryPanelProps = {
  entries: QueryHistoryEntry[];
  onPick: (entry: QueryHistoryEntry) => void;
  onClose: () => void;
};

function previewSql(sql: string) {
  const compact = sql.replace(/\s+/g, " ").trim();
  return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
}

export function HistoryPanel({ entries, onPick, onClose }: HistoryPanelProps) {
  return (
    <div className="history-panel" role="dialog" aria-label="查询历史">
      <div className="history-head">
        <strong>历史</strong>
        <button type="button" className="btn btn-ghost btn-compact" onClick={onClose}>
          关闭
        </button>
      </div>
      {entries.length === 0 ? (
        <div className="history-empty">当前连接还没有查询历史</div>
      ) : (
        <ul className="history-list">
          {entries.map((entry, index) => (
            <li key={`${entry.timestamp}-${index}`}>
              <button type="button" className="history-item" onClick={() => onPick(entry)}>
                <span className="history-sql">{previewSql(entry.sql)}</span>
                <span className="history-meta">
                  {entry.explain ? "解释" : "执行"}
                  {entry.success ? "" : " · 失败"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
