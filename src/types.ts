export type Connection = {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl: boolean;
};

export type SessionRestoredEvent = {
  connectionId: string;
};

export type SessionLostEvent = {
  connectionId: string;
  message: string;
};

export type ConnectionDraft = Omit<Connection, "id"> & {
  id?: string;
  password: string;
};

export type SchemaColumn = {
  name: string;
  dataType: string;
  nullable: boolean;
  primaryKey: boolean;
};

export type SchemaIndex = {
  name: string;
  columns: string[];
  unique: boolean;
};

export type SchemaTable = {
  name: string;
  kind: string;
  columns: SchemaColumn[];
  indexes?: SchemaIndex[];
};

export type EditorSettings = {
  editorFontFamily: string;
  editorFontSize: number;
};

export type SystemFont = {
  family: string;
  monospace: boolean;
};

export type SchemaDatabase = {
  name: string;
  tables: SchemaTable[];
};

export type QueryResult = {
  columns: string[];
  rows: string[][];
  truncated: boolean;
  rowCount: number;
  durationMs: number;
};

export type SqlRowsResult = QueryResult & { kind: "rows" };

export type SqlExecResult = {
  kind: "exec";
  affectedRows: number;
  message: string;
  durationMs: number;
};

export type SqlStatementResult = SqlRowsResult | SqlExecResult;

export type SqlErrorResult = {
  kind: "error";
  statementIndex: number;
  code: number;
  message: string;
  durationMs: number;
};

export type QueryHistoryEntry = {
  connectionId: string;
  sql: string;
  explain: boolean;
  timestamp: string;
  success: boolean;
};

export type WorkspaceTab = {
  id: string;
  title: string;
  sql: string;
};

export type WorkspaceFile = {
  tabs: WorkspaceTab[];
  activeTabId: string;
};

export type ResultTab = SqlStatementResult | SqlErrorResult;
