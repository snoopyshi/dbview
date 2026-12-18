import {
  ChevronDown,
  ChevronRight,
  Columns3,
  Database,
  Eye,
  Hash,
  Key,
  ListTree,
  Table,
  type LucideIcon,
} from "lucide-react";

export type TreeObjectKind =
  | "database"
  | "table"
  | "view"
  | "column"
  | "primaryKey"
  | "indexes"
  | "index";

const OBJECT_ICONS: Record<TreeObjectKind, LucideIcon> = {
  database: Database,
  table: Table,
  view: Eye,
  column: Columns3,
  primaryKey: Key,
  indexes: ListTree,
  index: Hash,
};

const ICON_CLASS: Record<TreeObjectKind, string> = {
  database: "tree-icon tree-icon-database",
  table: "tree-icon tree-icon-table",
  view: "tree-icon tree-icon-view",
  column: "tree-icon tree-icon-column",
  primaryKey: "tree-icon tree-icon-key",
  indexes: "tree-icon tree-icon-indexes",
  index: "tree-icon tree-icon-index",
};

export function tableObjectKind(kind: string): "table" | "view" {
  return kind.trim().toUpperCase() === "VIEW" ? "view" : "table";
}

export function columnObjectKind(primaryKey: boolean): "column" | "primaryKey" {
  return primaryKey ? "primaryKey" : "column";
}

export function TreeIcon({ kind }: { kind: TreeObjectKind }) {
  const Icon = OBJECT_ICONS[kind];
  return <Icon className={ICON_CLASS[kind]} size={14} strokeWidth={2} aria-hidden />;
}

export function TreeChevron({ open }: { open: boolean }) {
  const Icon = open ? ChevronDown : ChevronRight;
  return <Icon className="tree-chevron" size={14} strokeWidth={2} aria-hidden />;
}
