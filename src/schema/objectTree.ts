import type { SchemaDatabase, SchemaIndex, SchemaTable } from "../types";

/** Count base tables. Views stay in the tree but are not part of the badge. */
export function countTables(database: SchemaDatabase): number {
  return database.tables.filter((table) => table.kind.trim().toUpperCase() === "TABLE").length;
}

export function indexCount(table: SchemaTable): number {
  return table.indexes?.length ?? 0;
}

/** Tables always show a count, including zero. Views only show one when they have indexes. */
export function shouldShowIndexBadge(table: SchemaTable): boolean {
  if (table.kind.trim().toUpperCase() === "VIEW") {
    return indexCount(table) > 0;
  }
  return true;
}

/** Omit an empty 索引 group so views and index-less tables stay compact. */
export function shouldShowIndexGroup(table: SchemaTable): boolean {
  return indexCount(table) > 0;
}

export function indexMeta(index: SchemaIndex): string {
  const columns = index.columns.map((column) => column.trim()).filter(Boolean).join(", ");
  const unique = index.unique && index.name.trim().toUpperCase() !== "PRIMARY";
  if (columns && unique) return `${columns} · UNIQUE`;
  if (columns) return columns;
  if (unique) return "UNIQUE";
  return "";
}
