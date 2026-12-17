import { useEffect, useMemo, useState } from "react";
import {
  connect,
  deleteConnection,
  disconnect,
  listConnections,
  listSchema,
  refreshSchema,
  saveConnection,
  testConnection,
} from "./api";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ConnectionDialog } from "./components/ConnectionDialog";
import { ResultsPanel, type ResultView } from "./components/ResultsPanel";
import { Sidebar } from "./components/Sidebar";
import { SqlConsole } from "./components/SqlConsole";
import { DEFAULT_SQL } from "./mock/data";
import type { Connection, ConnectionDraft, SchemaDatabase } from "./types";
import "./styles/workspace.css";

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
  const [schemaRefreshing, setSchemaRefreshing] = useState(false);

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) ?? null,
    [connections, activeConnectionId],
  );

  const connected = activeConnection !== null;
  const sessionLabel = connected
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

  async function openConnection(id: string) {
    setBusy(true);
    setBanner(null);
    setSchema(null);
    setSchemaError(null);
    try {
      const record = await connect(id);
      setActiveConnectionId(record.id);
      setSelectedColumn(null);
      setResultView({ kind: "idle" });
      try {
        setSchema(await listSchema());
      } catch (error) {
        setSchema(null);
        setSchemaError(error instanceof Error ? error.message : String(error));
      }
    } catch (error) {
      setActiveConnectionId(null);
      setSchema(null);
      setResultView({ kind: "empty" });
      setBanner(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function closeConnection() {
    setBusy(true);
    try {
      await disconnect();
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    } finally {
      setActiveConnectionId(null);
      setSelectedColumn(null);
      setSchema(null);
      setSchemaError(null);
      setResultView({ kind: "empty" });
      setBusy(false);
    }
  }

  async function onSelectConnection(id: string) {
    if (busy) return;
    if (id === activeConnectionId) {
      await closeConnection();
      return;
    }
    await openConnection(id);
  }

  function runSql() {
    if (!connected) return;
    setResultView({
      kind: "error",
      statementIndex: 1,
      code: 0,
      message: "SQL 执行尚未接入",
      durationMs: 0,
    });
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
        setActiveConnectionId(null);
        setSchema(null);
        setSchemaError(null);
        setResultView({ kind: "empty" });
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : String(error));
    }
    try {
      const next = await refreshConnections();
      if (activeConnectionId === id && !next.some((connection) => connection.id === id)) {
        setActiveConnectionId(null);
        setSchema(null);
        setSchemaError(null);
        setResultView({ kind: "empty" });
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
          {banner ? <div className="app-banner">{banner}</div> : null}
          <SqlConsole
            sql={sql}
            connected={connected}
            sessionLabel={sessionLabel}
            onSqlChange={setSql}
            onExecute={runSql}
          />
          <ResultsPanel view={resultView} />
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
          description={`将删除连接「${pendingDelete.name}」，并清除系统钥匙串中的密码。`}
          confirmLabel="删除"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void handleDeleteConnection()}
        />
      ) : null}
    </div>
  );
}
