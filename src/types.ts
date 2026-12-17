export type Connection = {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl: boolean;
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

export type SchemaTable = {
  name: string;
  kind: string;
  columns: SchemaColumn[];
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
