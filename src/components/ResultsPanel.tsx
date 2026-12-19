import { useMemo } from "react";
import { DataGrid, type Column } from "react-data-grid";
import "react-data-grid/lib/styles.css";
import { downloadTextFile, rowsToCsv, rowsToTsv } from "../export/resultExport";
import type { ResultTab, SqlRowsResult } from "../types";

export type ResultView =
  | { kind: "idle" }
  | { kind: "empty" }
  | { kind: "cancelled" }
  | { kind: "syntax-ok"; statementCount: number }
  | { kind: "syntax-empty" }
  | {
      kind: "syntax-error";
      statementIndex: number;
      message: string;
      line: number;
      column: number;
    }
  | { kind: "batch"; items: ResultTab[]; activeIndex: number };

type ResultsPanelProps = {
  view: ResultView;
  onSelectTab?: (index: number) => void;
};

type ResultGridRow = {
  __rowId: string;
  [columnKey: string]: string;
};

function tabLabel(item: ResultTab, index: number) {
  if (item.kind === "error") return `错误 ${item.statementIndex}`;
  return `结果 ${index + 1}`;
}

function columnKey(index: number) {
  return `c${index}`;
}

function ResultGrid({ result }: { result: SqlRowsResult }) {
  const columns = useMemo<Column<ResultGridRow>[]>(
    () =>
      result.columns.map((name, index) => ({
        key: columnKey(index),
        name,
        resizable: true,
      })),
    [result.columns],
  );

  const rows = useMemo<ResultGridRow[]>(
    () =>
      result.rows.map((row, rowIndex) => {
        const item: ResultGridRow = { __rowId: String(rowIndex) };
        row.forEach((cell, columnIndex) => {
          item[columnKey(columnIndex)] = cell;
        });
        return item;
      }),
    [result.rows],
  );

  return (
    <DataGrid
      className="rdg-light result-grid"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.__rowId}
      defaultColumnOptions={{ resizable: true }}
      onCellClick={(args) => {
        const value = args.row[args.column.key];
        if (typeof value === "string") {
          void navigator.clipboard.writeText(value);
        }
      }}
    />
  );
}

export function ResultsPanel({ view, onSelectTab }: ResultsPanelProps) {
  const active =
    view.kind === "batch" ? view.items[view.activeIndex] ?? view.items[0] : null;
  const showGrid = active?.kind === "rows";
  const rowsResult = active?.kind === "rows" ? active : null;

  function exportCsv() {
    if (!rowsResult) return;
    const csv = rowsToCsv(rowsResult.columns, rowsResult.rows);
    downloadTextFile("dbview-result.csv", csv);
  }

  async function copyTsv() {
    if (!rowsResult) return;
    const tsv = rowsToTsv(rowsResult.columns, rowsResult.rows);
    await navigator.clipboard.writeText(tsv);
  }

  return (
    <section className="results-pane">
      <div className="tabs">
        <div className="tabs-row">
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
        {rowsResult ? (
          <div className="result-actions">
            <button type="button" className="btn btn-outline btn-compact" onClick={exportCsv}>
              导出 CSV
            </button>
            <button
              type="button"
              className="btn btn-outline btn-compact"
              onClick={() => void copyTsv()}
            >
              复制 TSV
            </button>
          </div>
        ) : null}
      </div>

      <div className={`results-body${showGrid ? " has-grid" : ""}`}>
        {view.kind === "idle" || view.kind === "empty" ? (
          <div className="results-empty">
            <strong>{view.kind === "idle" ? "等待查询" : "打开连接后执行查询"}</strong>
            <span>{view.kind === "idle" ? "编写 SQL 后点击执行" : "打开连接后执行查询"}</span>
          </div>
        ) : null}

        {view.kind === "cancelled" ? (
          <div className="results-empty">
            <strong>查询已取消</strong>
            <span>当前会话仍保持打开，可以继续执行</span>
          </div>
        ) : null}

        {view.kind === "syntax-ok" ? (
          <div className="exec-panel">
            <h3>语法检查通过</h3>
            <div className="exec-affected">共 {view.statementCount} 条语句</div>
            <div className="exec-msg">仅检查语法，不代表语句可以执行成功</div>
          </div>
        ) : null}

        {view.kind === "syntax-empty" ? (
          <div className="results-empty">
            <strong>没有可检查的语句</strong>
            <span>编写 SQL 后再检查语法</span>
          </div>
        ) : null}

        {view.kind === "syntax-error" ? (
          <div className="error-panel">
            <h3>语句 {view.statementIndex} 语法错误</h3>
            <div className="error-code">
              第 {view.line} 行，第 {view.column} 列
            </div>
            <div className="error-msg">{view.message}</div>
          </div>
        ) : null}

        {active?.kind === "rows" ? <ResultGrid result={active} /> : null}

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
        {view.kind === "cancelled" ? (
          <>
            <span>查询已取消</span>
            <span />
          </>
        ) : null}
        {view.kind === "syntax-ok" ? (
          <>
            <span>语法检查通过 · {view.statementCount} 条</span>
            <span />
          </>
        ) : null}
        {view.kind === "syntax-empty" ? (
          <>
            <span>没有可检查的语句</span>
            <span />
          </>
        ) : null}
        {view.kind === "syntax-error" ? (
          <>
            <span>
              语法错误 · 语句 {view.statementIndex} · 第 {view.line} 行
            </span>
            <span />
          </>
        ) : null}
      </div>
    </section>
  );
}
