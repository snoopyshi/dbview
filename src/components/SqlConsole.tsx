import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { SQLNamespace } from "@codemirror/lang-sql";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorFontExtension, mysqlSqlSetup, mysqlSqlTheme } from "../editor/mysqlSql";
import { runSqlKeymap } from "../editor/runSqlKeymap";
import { hasTextSelection, sqlToRun } from "../editor/sqlToRun";
import type { EditorSettings } from "../types";

export type SqlConsoleHandle = {
  /** Run the active selection or the full document. Returns false when the key should not be consumed. */
  run: () => boolean;
  /** Select and scroll to a document range after a syntax check. */
  reveal: (from: number, to: number) => void;
};

type SqlConsoleProps = {
  sql: string;
  connected: boolean;
  connecting: boolean;
  executing: boolean;
  running: boolean;
  checking: boolean;
  historyEnabled: boolean;
  sessionLabel: string;
  editorFont: EditorSettings;
  schemaNamespace?: SQLNamespace;
  defaultSchema?: string;
  onSqlChange: (value: string) => void;
  onExecute: (sql: string) => void;
  onExplain?: (sql: string) => void;
  onCheck?: (doc: string, from: number, to: number) => void;
  onCancel?: () => void;
  onOpenHistory?: () => void;
  onCancelConnecting?: () => void;
};

function shortcutLabel(): string {
  if (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)) {
    return "⌘↩";
  }
  return "Ctrl+Enter";
}

export const SqlConsole = forwardRef<SqlConsoleHandle, SqlConsoleProps>(function SqlConsole(
  {
    sql,
    connected,
    connecting,
    executing,
    running,
    checking,
    historyEnabled,
    sessionLabel,
    editorFont,
    schemaNamespace = {},
    defaultSchema,
    onSqlChange,
    onExecute,
    onExplain,
    onCheck,
    onCancel,
    onOpenHistory,
    onCancelConnecting,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const languageCompartmentRef = useRef(new Compartment());
  const fontCompartmentRef = useRef(new Compartment());
  const onSqlChangeRef = useRef(onSqlChange);
  const onExecuteRef = useRef(onExecute);
  const sqlRef = useRef(sql);
  const connectedRef = useRef(connected);
  const executingRef = useRef(executing);
  const editorFontRef = useRef(editorFont);
  const runRef = useRef<(view: EditorView) => boolean>(() => false);
  onSqlChangeRef.current = onSqlChange;
  onExecuteRef.current = onExecute;
  sqlRef.current = sql;
  connectedRef.current = connected;
  executingRef.current = executing;
  editorFontRef.current = editorFont;

  runRef.current = (view: EditorView) => {
    if (executingRef.current) return true;
    if (!connectedRef.current) return false;
    const range = view.state.selection.main;
    const text = sqlToRun(view.state.doc.toString(), range.from, range.to);
    if (!text.trim()) return true;
    onExecuteRef.current(text);
    return true;
  };

  useImperativeHandle(
    ref,
    () => ({
      run: () => {
        const view = viewRef.current;
        if (!view) return false;
        return runRef.current(view);
      },
      reveal: (from, to) => {
        const view = viewRef.current;
        if (!view) return;
        const length = view.state.doc.length;
        const start = Math.max(0, Math.min(from, to, length));
        const end = Math.max(start, Math.min(Math.max(from, to), length));
        view.dispatch({
          selection: { anchor: start, head: end },
          effects: EditorView.scrollIntoView(start, { y: "center" }),
        });
        view.focus();
      },
    }),
    [],
  );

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
          fontCompartmentRef.current.of(editorFontExtension(editorFontRef.current)),
          runSqlKeymap((view) => runRef.current(view)),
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
      effects: fontCompartmentRef.current.reconfigure(editorFontExtension(editorFont)),
    });
  }, [editorFont]);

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

  function check() {
    const view = viewRef.current;
    const doc = view ? view.state.doc.toString() : sql;
    const range = view ? view.state.selection.main : selection;
    onCheck?.(doc, range.from, range.to);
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
            onClick={running ? onCancel : execute}
            disabled={running ? !onCancel : !connected || executing || !runnable}
          >
            {running ? "取消" : "执行"}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={explain}
            disabled={!connected || executing || running || !runnable || !onExplain}
          >
            解释
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={check}
            disabled={checking || executing || running || !runnable || !onCheck}
          >
            {checking ? "检查中" : "检查"}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onOpenHistory}
            disabled={!historyEnabled || !onOpenHistory}
          >
            历史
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
        <span className="hint">
          {showSelectionHint ? "将执行选区" : `有选区执行选区 · 否则全文 · ${shortcutLabel()}`}
        </span>
      </div>
      <div ref={hostRef} className={`sql-editor${connected ? "" : " placeholder-mode"}`} />
    </section>
  );
});
