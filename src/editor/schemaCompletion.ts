import type { SQLNamespace } from "@codemirror/lang-sql";
import type { SchemaDatabase } from "../types";

/** Build a lang-sql schema namespace from the object-tree cache. */
export function schemaToSqlNamespace(schema: SchemaDatabase[] | null | undefined): SQLNamespace {
  if (!schema || schema.length === 0) {
    return {};
  }

  const root: Record<string, SQLNamespace> = {};
  for (const database of schema) {
    const tables: Record<string, SQLNamespace> = {};
    for (const table of database.tables) {
      tables[table.name] = table.columns.map((column) => column.name);
    }
    root[database.name] = tables;
  }
  return root;
}
