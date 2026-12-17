export type Connection = {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl: boolean;
};

export type TreeColumn = {
  name: string;
  meta: string;
  primaryKey?: boolean;
};

export type TreeTable = {
  name: string;
  kind: "TABLE" | "VIEW";
  columns?: TreeColumn[];
};

export type QueryResult = {
  columns: string[];
  rows: string[][];
  truncated: boolean;
  rowCount: number;
  durationMs: number;
};

export const MOCK_CONNECTIONS: Connection[] = [
  {
    id: "conn-local",
    name: "local-mysql",
    host: "127.0.0.1",
    port: 3306,
    database: "app",
    username: "app",
    ssl: false,
  },
  {
    id: "conn-staging",
    name: "staging",
    host: "db.staging.internal",
    port: 3306,
    database: "app",
    username: "app",
    ssl: false,
  },
];

export const MOCK_OBJECT_TREE: TreeTable[] = [
  {
    name: "users",
    kind: "TABLE",
    columns: [
      { name: "id", meta: "INT · PK", primaryKey: true },
      { name: "email", meta: "VARCHAR" },
      { name: "created_at", meta: "DATETIME" },
    ],
  },
  { name: "orders", kind: "TABLE" },
  { name: "active_users", kind: "VIEW" },
];

export const DEFAULT_SQL = `SELECT id, email, created_at
FROM users
WHERE created_at >= '2026-01-01'
ORDER BY id DESC;`;

export const MOCK_SELECT_RESULT: QueryResult = {
  columns: ["id", "email", "created_at"],
  rows: [
    ["1042", "alice@example.com", "2026-03-12 09:14:22"],
    ["1041", "bob@example.com", "2026-03-11 18:02:01"],
    ["1040", "carol@example.com", "2026-03-10 11:45:33"],
    ["1039", "dave@example.com", "2026-03-09 07:20:10"],
    ["1038", "erin@example.com", "2026-03-08 22:01:55"],
  ],
  truncated: true,
  rowCount: 1000,
  durationMs: 42,
};

export const MOCK_ERROR_SQL = `SELECT 1;
SELECT * FORM users;`;

export const MOCK_DESTRUCTIVE_SQL = `DROP TABLE users;
DELETE FROM sessions;`;

/** 简化：首个关键字为 DROP/TRUNCATE/ALTER，或 DELETE/UPDATE 且无 WHERE */
export function findDestructiveStatements(sql: string): string[] {
  const parts = sql
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.filter((stmt) => {
    const upper = stmt.replace(/--.*$/gm, "").toUpperCase();
    const first = upper.match(/\b(DROP|TRUNCATE|ALTER|DELETE|UPDATE)\b/);
    if (!first) return false;
    const kw = first[1];
    if (kw === "DROP" || kw === "TRUNCATE" || kw === "ALTER") return true;
    return !/\bWHERE\b/.test(upper);
  });
}

export function looksLikeSyntaxError(sql: string): boolean {
  return /\bFORM\b/i.test(sql);
}
