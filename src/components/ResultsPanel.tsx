import type { ResultTab } from "../types";

export type ResultView =
  | { kind: "idle" }
  | { kind: "empty" }
  | { kind: "batch"; items: ResultTab[]; activeIndex: number };

type ResultsPanelProps = {
  view: ResultView;
  onSelectTab?: (index: number) => void;
};

function tabLabel(item: ResultTab, index: number) {
  if (item.kind === "error") return `错误 ${item.statementIndex}`;
  return `结果 ${index + 1}`;
}

export function ResultsPanel({ view, onSelectTab }: ResultsPanelProps) {
  const active =
    view.kind === "batch" ? view.items[view.activeIndex] ?? view.items[0] : null;

  return (
    <section className="results-pane">
      <div className="tabs">
        {view.kind === "batch" ? (
          view.items.map((item, index) => (
            <button
              key={`${item.kind}-${index}`}
              type="button"
              className={`tab${index === view.activeIndex ? " active" : ""}${
                item.kind === "error" ? " error" : ""
              }`}
              onClick={() => onSelectTab?.(index)}
            >
              {tabLabel(item, index)}
            </button>
          ))
        ) : (
          <button type="button" className="tab active">
            结果
          </button>
        )}
      </div>

      <div className="results-body">
        {view.kind === "idle" || view.kind === "empty" ? (
          <div className="results-empty">
            <strong>{view.kind === "idle" ? "等待查询" : "打开连接后执行查询"}</strong>
            <span>{view.kind === "idle" ? "编写 SQL 后点击执行" : "打开连接后执行查询"}</span>
          </div>
        ) : null}

        {active?.kind === "rows" ? (
          <table className="data-table">
            <thead>
              <tr>
                {active.columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.rows.map((row, i) => (
                <tr key={`${row[0] ?? ""}-${i}`}>
                  {row.map((cell, j) => (
                    <td
                      key={`${i}-${j}`}
                      title="单击复制"
                      onClick={() => {
                        void navigator.clipboard.writeText(cell);
                      }}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}

        {active?.kind === "exec" ? (
          <div className="exec-panel">
            <h3>执行成功</h3>
            <div className="exec-affected">影响行数 {active.affectedRows}</div>
            {active.message ? <div className="exec-msg">{active.message}</div> : null}
          </div>
        ) : null}

        {active?.kind === "error" ? (
          <div className="error-panel">
            <h3>语句 {active.statementIndex} 执行失败</h3>
            <div className="error-code">错误码 {active.code}</div>
            <div className="error-msg">{active.message}</div>
          </div>
        ) : null}
      </div>

      <div className="status-bar">
        {active?.kind === "rows" ? (
          <>
            <span className="warn">
              {active.rowCount} 行{active.truncated ? " · 已截断" : ""}
            </span>
            <span>{active.durationMs} ms</span>
          </>
        ) : null}
        {active?.kind === "exec" ? (
          <>
            <span>影响 {active.affectedRows} 行</span>
            <span>{active.durationMs} ms</span>
          </>
        ) : null}
        {active?.kind === "error" ? (
          <>
            <span>错误 · 语句 {active.statementIndex}</span>
            <span>{active.durationMs} ms</span>
          </>
        ) : null}
        {view.kind === "idle" || view.kind === "empty" ? (
          <>
            <span>未执行</span>
            <span />
          </>
        ) : null}
      </div>
    </section>
  );
}
