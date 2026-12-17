import { useEffect, useMemo, useRef, useState } from "react";
import {
  connect,
  deleteConnection,
  disconnect,
  executeSql,
  listConnections,
  listenSessionEvents,
  listSchema,
  refreshSchema,
  saveConnection,
  testConnection,
} from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ConnectionDialog } from "./components/ConnectionDialog";
import { ErrorBanner } from "./components/ErrorBanner";
import { ResultsPanel, type ResultView } from "./components/ResultsPanel";
import { Sidebar } from "./components/Sidebar";
import { SqlConsole } from "./components/SqlConsole";
import { DEFAULT_SQL } from "./mock/data";
import { splitSql } from "./sql/splitSql";
import type { Connection, ConnectionDraft, ResultTab, SchemaDatabase } from "./types";
import "./styles/workspace.css";

function parseMysqlError(text: string): { code: number; message: string } {
  const match = text.match(/^(\d+):\s*([\s\S]*)$/);
  if (match) {
    return { code: Number(match[1]), message: match[2] };
  }
  return { code: 0, message: text };
}

function sessionRestored(message: string) {
  return message.includes("连接已恢复，请重新执行");
}

function sessionLost(message: string) {
  if (sessionRestored(message)) {
    return false;
  }
  const lower = message.toLowerCase();
  return (
    message.includes("当前没有打开的连接") ||
    lower.includes("gone away") ||
    lower.includes("lost connection") ||
    message.startsWith("2006:") ||
    message.startsWith("2013:")
  );
}

export default function App() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null);
  const [sql, setSql] = useState(DEFAULT_SQL);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [schema, setSchema] = useState<SchemaDatabase[] | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [resultView, setResultView] = useState<ResultView>({ kind: "empty" });
  const [dialog, setDialog] = useState<{ mode: "new" } | { mode: "edit"; connection: Connection } | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<Connection | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [schemaRefreshing, setSchemaRefreshing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const activeConnectionIdRef = useRef<string | null>(null);
  const connectGenerationRef = useRef(0);
  activeConnectionIdRef.current = activeConnectionId;

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) ?? null,
    [connections, activeConnectionId],
  );

  const connectingConnection = useMemo(
    () => connections.find((c) => c.id === connectingId) ?? null,
    [connections, connectingId],
  );

  const connected = activeConnection !== null && connectingId === null;
  const sessionLabel = connectingConnection
    ? `正在连接 ${connectingConnection.name}…`
    : connected
      ? `${activeConnection.name} / ${activeConnection.database || "default"}`
      : "未连接";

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

  function clearSessionUi() {
    setActiveConnectionId(null);
    setSelectedColumn(null);
    setSchema(null);
    setSchemaError(null);
    setResultView({ kind: "empty" });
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
      setResultView({ kind: "idle" });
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

  async function runSql(sqlText: string) {
    if (!connected || executing) return;
    const statements = splitSql(sqlText);
    if (statements.length === 0) {
      setResultView({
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

    setExecuting(true);
    const items: ResultTab[] = [];
    try {
      for (let index = 0; index < statements.length; index += 1) {
        const started = performance.now();
        try {
          const results = await executeSql(statements[index]);
          items.push(...results);
        } catch (error) {
          const raw = error instanceof Error ? error.message : String(error);
          const parsed = parseMysqlError(raw);
          items.push({
            kind: "error",
            statementIndex: index + 1,
            code: parsed.code,
            message: parsed.message,
            durationMs: Math.round(performance.now() - started),
          });
          setResultView({
            kind: "batch",
            items: [...items],
            activeIndex: items.length - 1,
          });
          if (sessionLost(raw)) {
            setActiveConnectionId(null);
            setSelectedColumn(null);
            setSchema(null);
            setSchemaError(null);
            setBanner("连接已断开，请重新打开连接");
          }
          return;
        }
      }
      setResultView({
        kind: "batch",
        items,
        activeIndex: Math.max(0, items.length - 1),
      });
    } finally {
      setExecuting(false);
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

  return (
    <div className="app-root">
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
          <SqlConsole
            sql={sql}
            connected={connected}
            connecting={connectingId !== null}
            executing={executing}
            sessionLabel={sessionLabel}
            onSqlChange={setSql}
            onExecute={(sqlText) => void runSql(sqlText)}
            onCancelConnecting={cancelConnecting}
          />
          <ResultsPanel
            view={resultView}
            onSelectTab={(index) => {
              setResultView((current) =>
                current.kind === "batch" ? { ...current, activeIndex: index } : current,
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
    </div>
  );
}
