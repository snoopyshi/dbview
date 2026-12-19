import { useEffect, useMemo, useRef, useState } from "react";
import {
  cancelQuery,
  connect,
  deleteConnection,
  disconnect,
  executeSql,
  getSettings,
  getWorkspace,
  isDesktopApp,
  listConnections,
  listenOpenEditorFont,
  listenOpenMcpInfo,
  listenSessionEvents,
  listQueryHistory,
  listSchema,
  recordQueryHistory,
  refreshSchema,
  saveConnection,
  saveSettings,
  saveWorkspace,
  testConnection,
} from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ConnectionDialog } from "./components/ConnectionDialog";
import { ConsoleTabs } from "./components/ConsoleTabs";
import { EditorFontDialog } from "./components/EditorFontDialog";
import { McpInfoDialog } from "./components/McpInfoDialog";
import { ErrorBanner } from "./components/ErrorBanner";
import { HistoryPanel } from "./components/HistoryPanel";
import { ResultsPanel, type ResultView } from "./components/ResultsPanel";
import { Sidebar } from "./components/Sidebar";
import { SqlConsole, type SqlConsoleHandle } from "./components/SqlConsole";
import { WindowMenu } from "./components/WindowMenu";
import { createConsoleTab, type ConsoleTabState } from "./consoleTabs";
import { DEFAULT_EDITOR_FONT, normalizeEditorSettings } from "./editor/editorFont";
import { schemaToSqlNamespace } from "./editor/schemaCompletion";
import { findDangerousStatements } from "./sql/dangerousSql";
import {
  beginRunning,
  createExecutionGate,
  endExecution,
  tryBeginExecution,
} from "./sql/executionGate";
import { isQueryCancelled, isSessionLost } from "./sql/queryCancel";
import { checkSqlSyntax } from "./sql/sqlSyntaxCheck";
import { splitSql } from "./sql/splitSql";
import type {
  Connection,
  ConnectionDraft,
  EditorSettings,
  QueryHistoryEntry,
  ResultTab,
  SchemaDatabase,
} from "./types";
import { restoreWorkspaceTabs, workspaceFromTabs } from "./workspace";
import "./styles/workspace.css";

function parseMysqlError(text: string): { code: number; message: string } {
  const match = text.match(/^(\d+):\s*([\s\S]*)$/);
  if (match) {
    return { code: Number(match[1]), message: match[2] };
  }
  return { code: 0, message: text };
}

function wrapExplain(sqlText: string): string {
  const trimmed = sqlText.trim().replace(/;+\s*$/, "");
  return `EXPLAIN ${trimmed}`;
}

export default function App() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null);
  const bootTabRef = useRef<ConsoleTabState | null>(null);
  if (bootTabRef.current === null) {
    bootTabRef.current = createConsoleTab();
  }
  const [tabs, setTabs] = useState<ConsoleTabState[]>([bootTabRef.current]);
  const [activeTabId, setActiveTabId] = useState(bootTabRef.current.id);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [schema, setSchema] = useState<SchemaDatabase[] | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ mode: "new" } | { mode: "edit"; connection: Connection } | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<Connection | null>(null);
  const [pendingDanger, setPendingDanger] = useState<{
    statements: string[];
    sqlText: string;
    tabId: string;
  } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [schemaRefreshing, setSchemaRefreshing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<QueryHistoryEntry[]>([]);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [editorFont, setEditorFont] = useState<EditorSettings>(DEFAULT_EDITOR_FONT);
  const [fontDialogOpen, setFontDialogOpen] = useState(false);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  const activeConnectionIdRef = useRef<string | null>(null);
  const activeTabIdRef = useRef(activeTabId);
  const sqlConsoleRef = useRef<SqlConsoleHandle>(null);
  const gateRef = useRef(createExecutionGate());
  const fontDirtyRef = useRef(false);
  const persistDisabledRef = useRef(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const workspaceChainRef = useRef<Promise<void>>(Promise.resolve());
  const connectGenerationRef = useRef(0);
  activeConnectionIdRef.current = activeConnectionId;
  activeTabIdRef.current = activeTabId;
  const blockRunRef = useRef(false);
  blockRunRef.current =
    dialog !== null ||
    pendingDelete !== null ||
    pendingDanger !== null ||
    fontDialogOpen ||
    mcpDialogOpen;

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) ?? null,
    [connections, activeConnectionId],
  );

  const connectingConnection = useMemo(
    () => connections.find((c) => c.id === connectingId) ?? null,
    [connections, connectingId],
  );

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const connected = activeConnection !== null && connectingId === null;
  const sessionLabel = connectingConnection
    ? `正在连接 ${connectingConnection.name}…`
    : connected
      ? `${activeConnection.name} / ${activeConnection.database || "default"}`
      : "未连接";

  const schemaNamespace = useMemo(() => schemaToSqlNamespace(schema), [schema]);
  const defaultSchema = activeConnection?.database || undefined;

  function updateTab(tabId: string, patch: Partial<ConsoleTabState>) {
    setTabs((current) => current.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)));
  }

  function setTabResult(tabId: string, resultView: ResultView) {
    updateTab(tabId, { resultView });
  }

  async function refreshConnections() {
    const next = await listConnections();
    setConnections(next);
    return next;
  }

  useEffect(() => {
    void refreshConnections().catch((error) => {
      setBanner(error instanceof Error ? error.message : String(error));
      setConnections([]);
    });
  }, []);

  useEffect(() => {
    void getSettings()
      .then((settings) => {
        if (fontDirtyRef.current) return;
        setEditorFont(normalizeEditorSettings(settings));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void getWorkspace()
      .then((workspace) => {
        const restored = restoreWorkspaceTabs(workspace);
        setTabs(restored.tabs);
        setActiveTabId(restored.activeTabId);
      })
      .catch(() => undefined)
      .finally(() => {
        setWorkspaceReady(true);
      });
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.key !== "Enter" || event.altKey || event.shiftKey) return;
      if (!event.metaKey && !event.ctrlKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, .cm-editor, [contenteditable='true']")) return;
      if (document.querySelector(".overlay")) return;
      const handled = sqlConsoleRef.current?.run() ?? false;
      if (handled) event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function persistEditorFont(next: EditorSettings) {
    if (persistDisabledRef.current) return;
    const normalized = normalizeEditorSettings(next);
    saveChainRef.current = saveChainRef.current.then(async () => {
      if (persistDisabledRef.current) return;
      try {
        await saveSettings(normalized);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("桌面窗口")) {
          persistDisabledRef.current = true;
          return;
        }
        setBanner(message);
      }
    });
  }

  function updateEditorFont(next: EditorSettings) {
    const normalized = normalizeEditorSettings(next);
    fontDirtyRef.current = true;
    setEditorFont(normalized);
    persistEditorFont(normalized);
  }

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenOpenEditorFont(() => setFontDialogOpen(true)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenOpenMcpInfo(() => setMcpDialogOpen(true)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenSessionEvents({
      onRestored: (event) => {
        if (event.connectionId === activeConnectionIdRef.current) {
          setBanner(null);
        }
      },
      onLost: (event) => {
        if (event.connectionId !== activeConnectionIdRef.current) {
          return;
        }
        clearSessionUi();
        setBanner("连接已断开，请重新打开连接");
      },
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!workspaceReady) return;
    workspaceChainRef.current = workspaceChainRef.current.then(async () => {
      if (!workspaceReady) return;
      try {
        await saveWorkspace(workspaceFromTabs(tabs, activeTabId));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("桌面窗口")) {
          return;
        }
        setBanner(message);
      }
    });
  }, [tabs, activeTabId, workspaceReady]);

  function clearSessionUi() {
    setActiveConnectionId(null);
    setSelectedColumn(null);
    setSchema(null);
    setSchemaError(null);
    setHistoryOpen(false);
    setHistoryEntries([]);
    setTabs((current) =>
      current.map((tab) => ({
        ...tab,
        resultView: { kind: "empty" },
      })),
    );
  }

  async function openConnection(id: string) {
    const generation = ++connectGenerationRef.current;
    setBusy(true);
    setConnectingId(id);
    setBanner(null);
    setSchema(null);
    setSchemaError(null);
    try {
      const record = await connect(id);
      if (generation !== connectGenerationRef.current) {
        await disconnect().catch(() => undefined);
        return;
      }
      setActiveConnectionId(record.id);
      setSelectedColumn(null);
      setTabs((current) =>
        current.map((tab) => ({
          ...tab,
          resultView: { kind: "idle" },
        })),
      );
      try {
        setSchema(await listSchema());
      } catch (error) {
        if (generation !== connectGenerationRef.current) {
          return;
        }
        setSchema(null);
        setSchemaError(error instanceof Error ? error.message : String(error));
      }
    } catch (error) {
      if (generation !== connectGenerationRef.current) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (message === "连接已取消") {
        return;
      }
      clearSessionUi();
      setBanner(message);
    } finally {
      if (generation === connectGenerationRef.current) {
        setConnectingId(null);
        setBusy(false);
      }
    }
  }

  function cancelConnecting() {
    if (connectingId === null) {
      return;
    }
    connectGenerationRef.current += 1;
    setConnectingId(null);
    setBusy(false);
    clearSessionUi();
    setBanner(null);
    void disconnect().catch(() => undefined);
  }

  async function closeConnection() {
    setBusy(true);
    try {
      await disconnect();
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    } finally {
      clearSessionUi();
      setBusy(false);
    }
  }

  async function onSelectConnection(id: string) {
    if (busy || executing) return;
    if (id === activeConnectionId) {
      await closeConnection();
      return;
    }
    await openConnection(id);
  }

  async function rememberHistory(sql: string, explain: boolean, success: boolean) {
    const connectionId = activeConnectionIdRef.current;
    if (!connectionId) return;
    try {
      const next = await recordQueryHistory({ connectionId, sql, explain, success });
      setHistoryEntries(next);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("桌面窗口")) {
        setBanner(message);
      }
    }
  }

  async function executeBatch(sqlText: string, tabId: string, explain = false) {
    if (!connected) {
      endExecution(gateRef.current);
      return;
    }
    if (!beginRunning(gateRef.current)) return;
    setExecuting(true);
    const items: ResultTab[] = [];
    try {
      const statements = splitSql(sqlText);
      if (statements.length === 0) {
        setTabResult(tabId, {
          kind: "batch",
          items: [
            {
              kind: "error",
              statementIndex: 1,
              code: 0,
              message: "没有可执行的语句",
              durationMs: 0,
            },
          ],
          activeIndex: 0,
        });
        return;
      }

      for (let index = 0; index < statements.length; index += 1) {
        const started = performance.now();
        try {
          const results = await executeSql(statements[index]);
          await rememberHistory(statements[index], explain, true);
          items.push(...results);
        } catch (error) {
          const raw = error instanceof Error ? error.message : String(error);
          await rememberHistory(statements[index], explain, false);
          if (isQueryCancelled(raw)) {
            setTabResult(tabId, { kind: "cancelled" });
            return;
          }
          const parsed = parseMysqlError(raw);
          items.push({
            kind: "error",
            statementIndex: index + 1,
            code: parsed.code,
            message: parsed.message,
            durationMs: Math.round(performance.now() - started),
          });
          setTabResult(tabId, {
            kind: "batch",
            items: [...items],
            activeIndex: items.length - 1,
          });
          if (isSessionLost(raw)) {
            setActiveConnectionId(null);
            setSelectedColumn(null);
            setSchema(null);
            setSchemaError(null);
            setBanner("连接已断开，请重新打开连接");
          }
          return;
        }
      }
      setTabResult(tabId, {
        kind: "batch",
        items,
        activeIndex: Math.max(0, items.length - 1),
      });
    } finally {
      endExecution(gateRef.current);
      setExecuting(false);
    }
  }

  async function requestCancel() {
    if (!executing) return;
    try {
      await cancelQuery();
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    }
  }

  async function openHistory() {
    if (!activeConnectionId) return;
    try {
      const next = await listQueryHistory(activeConnectionId);
      setHistoryEntries(next);
      setHistoryOpen(true);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    }
  }

  function requestExecute(sqlText: string) {
    if (!activeTab || blockRunRef.current) return;
    if (!tryBeginExecution(gateRef.current, connected)) return;
    const statements = splitSql(sqlText);
    const dangerous = findDangerousStatements(statements);
    if (dangerous.length > 0) {
      setPendingDanger({ statements: dangerous, sqlText, tabId: activeTab.id });
      return;
    }
    void executeBatch(sqlText, activeTab.id, false);
  }

  function requestExplain(sqlText: string) {
    if (!activeTab || blockRunRef.current) return;
    if (!tryBeginExecution(gateRef.current, connected)) return;
    void executeBatch(wrapExplain(sqlText), activeTab.id, true);
  }

  async function requestCheck(doc: string, from: number, to: number) {
    if (!activeTab || blockRunRef.current || checking || executing) return;
    const tabId = activeTab.id;
    setChecking(true);
    try {
      const result = await checkSqlSyntax(doc, from, to);
      if (result.ok) {
        setTabResult(tabId, { kind: "syntax-ok", statementCount: result.statementCount });
        return;
      }
      if (result.empty) {
        setTabResult(tabId, { kind: "syntax-empty" });
        return;
      }
      setTabResult(tabId, {
        kind: "syntax-error",
        statementIndex: result.issue.statementIndex,
        message: result.issue.message,
        line: result.issue.line,
        column: result.issue.column,
      });
      if (activeTabIdRef.current === tabId) {
        sqlConsoleRef.current?.reveal(result.issue.from, result.issue.to);
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  }

  async function handleSaveConnection(draft: ConnectionDraft) {
    const saved = await saveConnection(draft);
    await refreshConnections();
    setDialog(null);
    if (activeConnectionId === saved.id) {
      await openConnection(saved.id);
    }
  }

  async function handleRefreshSchema() {
    if (!connected || schemaRefreshing) return;
    setSchemaRefreshing(true);
    try {
      const next = await refreshSchema();
      setSchema(next);
      setSchemaError(null);
    } catch (error) {
      setSchemaError(error instanceof Error ? error.message : String(error));
    } finally {
      setSchemaRefreshing(false);
    }
  }

  async function handleDeleteConnection() {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    try {
      await deleteConnection(id);
      if (activeConnectionId === id) {
        clearSessionUi();
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    }
    try {
      const next = await refreshConnections();
      if (activeConnectionId === id && !next.some((connection) => connection.id === id)) {
        clearSessionUi();
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    }
  }

  function handleNewTab() {
    const tab = createConsoleTab({
      resultView: connected ? { kind: "idle" } : { kind: "empty" },
      sql: "",
    });
    setTabs((current) => [...current, tab]);
    setActiveTabId(tab.id);
  }

  function handleCloseTab(id: string) {
    setTabs((current) => {
      if (current.length === 1) {
        const replacement = createConsoleTab({
          resultView: connected ? { kind: "idle" } : { kind: "empty" },
          sql: "",
        });
        setActiveTabId(replacement.id);
        return [replacement];
      }
      const index = current.findIndex((tab) => tab.id === id);
      const next = current.filter((tab) => tab.id !== id);
      if (activeTabId === id) {
        const fallback = next[Math.max(0, index - 1)] ?? next[0];
        setActiveTabId(fallback.id);
      }
      return next;
    });
  }

  if (!activeTab) {
    return null;
  }

  return (
    <div className="app-root">
      {isDesktopApp() ? null : (
        <WindowMenu
          onOpenEditorFont={() => setFontDialogOpen(true)}
          onOpenMcpInfo={() => setMcpDialogOpen(true)}
        />
      )}
      <div className="shell">
        <Sidebar
          connections={connections}
          activeConnectionId={activeConnectionId}
          connectingId={connectingId}
          schema={schema}
          schemaError={schemaError}
          preferredDatabase={activeConnection?.database || null}
          selectedColumn={selectedColumn}
          onSelectConnection={(id) => void onSelectConnection(id)}
          onNewConnection={() => setDialog({ mode: "new" })}
          onEditConnection={(connection) => setDialog({ mode: "edit", connection })}
          onDeleteConnection={setPendingDelete}
          onSelectColumn={setSelectedColumn}
          schemaRefreshing={schemaRefreshing}
          onRefreshSchema={() => void handleRefreshSchema()}
        />
        <div className="main">
          {banner ? <ErrorBanner message={banner} /> : null}
          <ConsoleTabs
            tabs={tabs}
            activeId={activeTab.id}
            onSelect={setActiveTabId}
            onClose={handleCloseTab}
            onNew={handleNewTab}
            onRename={(id, title) => updateTab(id, { title })}
          />
          <SqlConsole
            ref={sqlConsoleRef}
            key={activeTab.id}
            sql={activeTab.sql}
            connected={connected}
            connecting={connectingId !== null}
            executing={executing || pendingDanger !== null}
            running={executing}
            checking={checking}
            historyEnabled={connected}
            sessionLabel={sessionLabel}
            editorFont={editorFont}
            schemaNamespace={schemaNamespace}
            defaultSchema={defaultSchema}
            onSqlChange={(value) => updateTab(activeTab.id, { sql: value })}
            onExecute={requestExecute}
            onExplain={requestExplain}
            onCheck={(doc, from, to) => void requestCheck(doc, from, to)}
            onCancel={() => void requestCancel()}
            onOpenHistory={() => void openHistory()}
            onCancelConnecting={cancelConnecting}
          />
          {historyOpen ? (
            <HistoryPanel
              entries={historyEntries}
              onClose={() => setHistoryOpen(false)}
              onPick={(entry) => {
                updateTab(activeTab.id, { sql: entry.sql });
                setHistoryOpen(false);
              }}
            />
          ) : null}
          <ResultsPanel
            view={activeTab.resultView}
            onSelectTab={(index) => {
              const tabId = activeTab.id;
              setTabs((current) =>
                current.map((tab) =>
                  tab.id === tabId && tab.resultView.kind === "batch"
                    ? { ...tab, resultView: { ...tab.resultView, activeIndex: index } }
                    : tab,
                ),
              );
            }}
          />
        </div>
      </div>

      {dialog ? (
        <ConnectionDialog
          initial={dialog.mode === "edit" ? dialog.connection : null}
          onClose={() => setDialog(null)}
          onSave={handleSaveConnection}
          onTest={async (draft) => {
            await testConnection(draft);
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title="确认删除连接"
          description={`将删除连接「${pendingDelete.name}」，并清除本机保存的密码。`}
          confirmLabel="删除"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void handleDeleteConnection()}
        />
      ) : null}

      {pendingDanger ? (
        <ConfirmDialog
          statements={pendingDanger.statements}
          onCancel={() => {
            endExecution(gateRef.current);
            setPendingDanger(null);
          }}
          onConfirm={() => {
            const { sqlText, tabId } = pendingDanger;
            setPendingDanger(null);
            void executeBatch(sqlText, tabId, false);
          }}
        />
      ) : null}

      {fontDialogOpen ? (
        <EditorFontDialog
          value={editorFont}
          onChange={updateEditorFont}
          onClose={() => setFontDialogOpen(false)}
        />
      ) : null}

      {mcpDialogOpen ? <McpInfoDialog onClose={() => setMcpDialogOpen(false)} /> : null}
    </div>
  );
}
