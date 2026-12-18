import { useEffect, useRef, useState } from "react";
import type { SQLNamespace } from "@codemirror/lang-sql";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { mysqlSqlSetup, mysqlSqlTheme } from "../editor/mysqlSql";
import { hasTextSelection, sqlToRun } from "../editor/sqlToRun";

type SqlConsoleProps = {
  sql: string;
  connected: boolean;
  connecting: boolean;
  executing: boolean;
  sessionLabel: string;
  schemaNamespace?: SQLNamespace;
  defaultSchema?: string;
  onSqlChange: (value: string) => void;
  onExecute: (sql: string) => void;
  onExplain?: (sql: string) => void;
  onCancelConnecting?: () => void;
};

export function SqlConsole({
  sql,
  connected,
  connecting,
  executing,
  sessionLabel,
  schemaNamespace = {},
  defaultSchema,
  onSqlChange,
  onExecute,
  onExplain,
  onCancelConnecting,
}: SqlConsoleProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const languageCompartmentRef = useRef(new Compartment());
  const onSqlChangeRef = useRef(onSqlChange);
  const sqlRef = useRef(sql);
  const connectedRef = useRef(connected);
  onSqlChangeRef.current = onSqlChange;
  sqlRef.current = sql;
  connectedRef.current = connected;

  const [selection, setSelection] = useState({ from: 0, to: 0 });

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    let alive = true;
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: sqlRef.current,
        extensions: [
          languageCompartmentRef.current.of(
            mysqlSqlSetup({
              schema: schemaNamespace,
              defaultSchema,
            }),
          ),
          themeCompartmentRef.current.of(mysqlSqlTheme(connectedRef.current)),
          EditorView.updateListener.of((update) => {
            if (!alive) return;
            if (update.docChanged) {
              onSqlChangeRef.current(update.state.doc.toString());
            }
            if (update.docChanged || update.selectionSet) {
              const range = update.state.selection.main;
              setSelection((current) =>
                current.from === range.from && current.to === range.to
                  ? current
                  : { from: range.from, to: range.to },
              );
            }
          }),
        ],
      }),
    });
    viewRef.current = view;

    return () => {
      alive = false;
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; schema updates reconfigure via the language compartment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(mysqlSqlTheme(connected)),
    });
  }, [connected]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartmentRef.current.reconfigure(
        mysqlSqlSetup({
          schema: schemaNamespace,
          defaultSchema,
        }),
      ),
    });
  }, [schemaNamespace, defaultSchema]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === sql) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: sql },
    });
  }, [sql]);

  const textToRun = sqlToRun(sql, selection.from, selection.to);
  const runnable = textToRun.trim().length > 0;
  const showSelectionHint = hasTextSelection(selection.from, selection.to);

  function currentRunnableText() {
    const view = viewRef.current;
    if (!view) return textToRun;
    const range = view.state.selection.main;
    return sqlToRun(view.state.doc.toString(), range.from, range.to);
  }

  function execute() {
    onExecute(currentRunnableText());
  }

  function explain() {
    onExplain?.(currentRunnableText());
  }

  return (
    <section className="sql-pane">
      <div className="toolbar">
        <div className="toolbar-left">
          <button
            type="button"
            className="btn btn-primary"
            onMouseDown={(event) => {
              // Keep focus in the editor so the selection is still available on click.
              event.preventDefault();
            }}
            onClick={execute}
            disabled={!connected || executing || !runnable}
          >
            执行
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={explain}
            disabled={!connected || executing || !runnable || !onExplain}
          >
            解释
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
        <span className="hint">{showSelectionHint ? "将执行选区" : "有选区执行选区 · 否则全文"}</span>
      </div>
      <div ref={hostRef} className={`sql-editor${connected ? "" : " placeholder-mode"}`} />
    </section>
  );
}
