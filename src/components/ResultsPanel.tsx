import type { QueryResult } from "../types";

export type ResultView =
  | { kind: "idle" }
  | { kind: "empty" }
  | { kind: "table"; result: QueryResult }
  | { kind: "error"; statementIndex: number; code: number; message: string; durationMs: number };

type ResultsPanelProps = {
  view: ResultView;
};

export function ResultsPanel({ view }: ResultsPanelProps) {
  return (
    <section className="results-pane">
      <div className="tabs">
        <button type="button" className="tab active">
          {view.kind === "table" ? "结果 1" : "结果"}
        </button>
      </div>

      <div className="results-body">
        {view.kind === "idle" || view.kind === "empty" ? (
          <div className="results-empty">
            <strong>{view.kind === "idle" ? "等待查询" : "打开连接后执行查询"}</strong>
            <span>{view.kind === "idle" ? "编写 SQL 后点击执行" : "打开连接后执行查询"}</span>
          </div>
        ) : null}

        {view.kind === "table" ? (
          <table className="data-table">
            <thead>
              <tr>
                {view.result.columns.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.result.rows.map((row, i) => (
                <tr key={`${row[0]}-${i}`}>
                  {row.map((cell, j) => (
                    <td key={`${i}-${j}`}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}

        {view.kind === "error" ? (
          <div className="error-panel">
            <h3>语句 {view.statementIndex} 执行失败</h3>
            <div className="error-code">错误码 {view.code}</div>
            <div className="error-msg">{view.message}</div>
          </div>
        ) : null}
      </div>

      <div className="status-bar">
        {view.kind === "table" ? (
          <>
            <span className="warn">
              {view.result.rowCount} 行{view.result.truncated ? " · 已截断" : ""}
            </span>
            <span>{view.result.durationMs} ms</span>
          </>
        ) : null}
        {view.kind === "error" ? (
          <>
            <span>错误 · 语句 {view.statementIndex}</span>
            <span>{view.durationMs} ms</span>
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
