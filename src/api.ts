import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Connection,
  ConnectionDraft,
  EditorSettings,
  QueryHistoryEntry,
  SchemaDatabase,
  SessionLostEvent,
  SessionRestoredEvent,
  SqlStatementResult,
  SystemFont,
  WorkspaceFile,
} from "./types";

const DESKTOP_ONLY = "请在 DBView 桌面窗口中使用连接功能";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    throw new Error(DESKTOP_ONLY);
  }
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new Error(typeof error === "string" ? error : String(error));
  }
}

export function listConnections() {
  return call<Connection[]>("list_connections");
}

export function saveConnection(draft: ConnectionDraft) {
  return call<Connection>("save_connection", {
    input: {
      id: draft.id ?? null,
      name: draft.name,
      host: draft.host,
      port: draft.port,
      database: draft.database,
      username: draft.username,
      ssl: draft.ssl,
      password: draft.password,
    },
  });
}

export function deleteConnection(id: string) {
  return call<void>("delete_connection", { id });
}

export function testConnection(draft: ConnectionDraft) {
  return call<void>("test_connection", {
    input: {
      id: draft.id ?? null,
      host: draft.host,
      port: draft.port,
      database: draft.database,
      username: draft.username,
      ssl: draft.ssl,
      password: draft.password,
    },
  });
}

export function connect(id: string) {
  return call<Connection>("connect", { id });
}

export function disconnect() {
  return call<void>("disconnect");
}

export function listSchema() {
  return call<SchemaDatabase[]>("list_schema");
}

export function refreshSchema() {
  return call<SchemaDatabase[]>("refresh_schema");
}

export function executeSql(sql: string) {
  return call<SqlStatementResult[]>("execute_sql", { sql });
}

export function cancelQuery() {
  return call<void>("cancel_query");
}

export function listQueryHistory(connectionId: string) {
  return call<QueryHistoryEntry[]>("list_query_history", { connectionId });
}

export function recordQueryHistory(input: {
  connectionId: string;
  sql: string;
  explain: boolean;
  success: boolean;
}) {
  return call<QueryHistoryEntry[]>("record_query_history", input);
}

export function getWorkspace() {
  return call<WorkspaceFile | null>("get_workspace");
}

export function saveWorkspace(workspace: WorkspaceFile) {
  return call<WorkspaceFile>("save_workspace", { workspace });
}

export function getSettings() {
  return call<EditorSettings>("get_settings");
}

export function saveSettings(settings: EditorSettings) {
  return call<EditorSettings>("save_settings", { settings });
}

export function listSystemFonts() {
  return call<SystemFont[]>("list_system_fonts");
}

export async function listenOpenEditorFont(handler: () => void): Promise<UnlistenFn> {
  if (!isTauri()) {
    return () => undefined;
  }
  return listen("open-editor-font", () => {
    handler();
  });
}

export type McpInfo = {
  url: string;
  token: string;
  enabled: boolean;
  listening: boolean;
  error: string | null;
};

export function getMcpInfo() {
  return call<McpInfo>("get_mcp_info");
}

export function setMcpEnabled(enabled: boolean) {
  return call<McpInfo>("set_mcp_enabled", { enabled });
}

export async function listenOpenMcpInfo(handler: () => void): Promise<UnlistenFn> {
  if (!isTauri()) {
    return () => undefined;
  }
  return listen("open-mcp-info", () => {
    handler();
  });
}

export function isDesktopApp() {
  return isTauri();
}

export async function listenSessionEvents(handlers: {
  onRestored: (event: SessionRestoredEvent) => void;
  onLost: (event: SessionLostEvent) => void;
}): Promise<UnlistenFn> {
  if (!isTauri()) {
    return () => undefined;
  }
  const unlistenRestored = await listen<SessionRestoredEvent>("session-restored", (event) => {
    handlers.onRestored(event.payload);
  });
  const unlistenLost = await listen<SessionLostEvent>("session-lost", (event) => {
    handlers.onLost(event.payload);
  });
  return () => {
    unlistenRestored();
    unlistenLost();
  };
}
