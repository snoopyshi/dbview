import { useEffect, useMemo, useState } from "react";
import {
  countTables,
  indexCount,
  indexMeta,
  shouldShowIndexBadge,
  shouldShowIndexGroup,
} from "../schema/objectTree";
import type { Connection, SchemaDatabase, SchemaTable } from "../types";
import { columnObjectKind, tableObjectKind, TreeChevron, TreeIcon } from "./treeIcons";

type SidebarProps = {
  connections: Connection[];
  activeConnectionId: string | null;
  connectingId: string | null;
  schema: SchemaDatabase[] | null;
  schemaError: string | null;
  preferredDatabase: string | null;
  selectedColumn: string | null;
  onSelectConnection: (id: string) => void;
  onNewConnection: () => void;
  onEditConnection: (connection: Connection) => void;
  onDeleteConnection: (connection: Connection) => void;
  onSelectColumn: (name: string) => void;
  schemaRefreshing: boolean;
  onRefreshSchema: () => void;
};

function columnMeta(column: SchemaDatabase["tables"][number]["columns"][number]) {
  const parts = [column.dataType, column.nullable ? "NULL" : "NOT NULL"];
  if (column.primaryKey) parts.push("PK");
  return parts.join(" · ");
}

function IndexGroup({
  table,
  tableKey,
  open,
  onToggle,
}: {
  table: SchemaTable;
  tableKey: string;
  open: boolean;
  onToggle: () => void;
}) {
  const indexes = table.indexes ?? [];
  return (
    <div>
      <button
        type="button"
        className="tree-node depth-2"
        aria-expanded={open}
        onClick={onToggle}
      >
        <TreeChevron open={open} />
        <TreeIcon kind="indexes" />
        <span className="tree-label">索引</span>
      </button>
      {open
        ? indexes.map((index, position) => {
            const meta = indexMeta(index);
            return (
              <div
                key={`${tableKey}.index.${position}.${index.name}`}
                className="tree-node depth-3"
                title={meta || index.name}
              >
                <TreeIcon kind="index" />
                <span className="tree-label" title={index.name}>
                  {index.name}
                </span>
                {meta ? <span className="tree-meta">{meta}</span> : null}
              </div>
            );
          })
        : null}
    </div>
  );
}

export function Sidebar({
  connections,
  activeConnectionId,
  connectingId,
  schema,
  schemaError,
  preferredDatabase,
  selectedColumn,
  onSelectConnection,
  onNewConnection,
  onEditConnection,
  onDeleteConnection,
  onSelectColumn,
  schemaRefreshing,
  onRefreshSchema,
}: SidebarProps) {
  const [openDatabases, setOpenDatabases] = useState<Record<string, boolean>>({});
  const [openTables, setOpenTables] = useState<Record<string, boolean>>({});
  const [openIndexGroups, setOpenIndexGroups] = useState<Record<string, boolean>>({});

  const defaultOpenDb = useMemo(() => {
    if (!schema || schema.length === 0) return null;
    if (preferredDatabase && schema.some((db) => db.name === preferredDatabase)) {
      return preferredDatabase;
    }
    return schema[0]?.name ?? null;
  }, [schema, preferredDatabase]);

  useEffect(() => {
    if (!schema) {
      setOpenDatabases({});
      setOpenTables({});
      setOpenIndexGroups({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const db of schema) {
      next[db.name] = db.name === defaultOpenDb;
    }
    setOpenDatabases(next);
    setOpenTables({});
    setOpenIndexGroups({});
  }, [schema, defaultOpenDb]);

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden />
        <div>
          <div className="brand-title">DBView</div>
          <div className="brand-sub">MySQL workbench</div>
        </div>
      </div>

      <div className="sec-head">
        <span className="sec-label">Connections</span>
        <button type="button" className="btn btn-primary" onClick={onNewConnection}>
          新建
        </button>
      </div>

      {connections.length === 0 ? (
        <div className="tree-empty">还没有保存的连接</div>
      ) : null}

      {connections.map((conn) => {
        const connecting = conn.id === connectingId;
        const active = conn.id === activeConnectionId && !connectingId;
        return (
          <div
            key={conn.id}
            className={`conn-card${active ? " active" : ""}${connecting ? " connecting" : ""}`}
          >
            <button
              type="button"
              className="conn-main"
              onClick={() => onSelectConnection(conn.id)}
              disabled={connectingId !== null}
            >
              <div className="conn-top">
                <div>
                  <div className="conn-name">{conn.name}</div>
                  <div className="conn-host">
                    {conn.host}:{conn.port}
                  </div>
                </div>
                {connecting ? (
                  <span className="badge connecting">
                    <span className="spinner spinner-sm" aria-hidden />
                    连接中
                  </span>
                ) : active ? (
                  <span className="badge">当前</span>
                ) : null}
              </div>
            </button>
            <div className="conn-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onEditConnection(conn)}
              >
                编辑
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onDeleteConnection(conn)}
              >
                删除
              </button>
            </div>
          </div>
        );
      })}

      <div className="sec-head">
        <span className="sec-label">Objects</span>
        <button
          type="button"
          className="btn btn-outline"
          onClick={onRefreshSchema}
          disabled={!activeConnectionId || !!connectingId || schemaRefreshing}
        >
          {schemaRefreshing ? "刷新中…" : "Refresh"}
        </button>
      </div>

      <div className="tree">
        {schemaError ? <div className="tree-empty">{schemaError}</div> : null}
        {connectingId ? (
          <div className="tree-empty">正在连接…</div>
        ) : !activeConnectionId ? (
          <div className="tree-empty">打开连接后显示库表结构</div>
        ) : !schema && !schemaError ? (
          <div className="tree-empty">正在读取库表结构…</div>
        ) : !schema ? null : schema.length === 0 ? (
          <div className="tree-empty">当前账号看不到数据库</div>
        ) : (
          schema.map((db) => {
            const dbOpen = !!openDatabases[db.name];
            const tables = countTables(db);
            return (
              <div key={db.name}>
                <button
                  type="button"
                  className="tree-node"
                  style={{ fontWeight: 650 }}
                  aria-expanded={dbOpen}
                  aria-label={`${db.name}，${tables} 张表`}
                  onClick={() =>
                    setOpenDatabases((prev) => ({ ...prev, [db.name]: !prev[db.name] }))
                  }
                >
                  <TreeChevron open={dbOpen} />
                  <TreeIcon kind="database" />
                  <span className="tree-label" title={db.name}>
                    {db.name}
                  </span>
                  <span className="tree-side">
                    <span className="tree-count" title={`${tables} 张表`}>
                      {tables}
                    </span>
                  </span>
                </button>
                {dbOpen
                  ? db.tables.map((table) => {
                      const tableKey = `${db.name}.${table.name}`;
                      const tableOpen = !!openTables[tableKey];
                      const indexes = indexCount(table);
                      const indexKey = `${tableKey}#indexes`;
                      return (
                        <div key={tableKey}>
                          <button
                            type="button"
                            className="tree-node depth-1"
                            aria-expanded={tableOpen}
                            aria-label={
                              shouldShowIndexBadge(table)
                                ? `${table.name}，${table.kind}，${indexes} 个索引`
                                : `${table.name}，${table.kind}`
                            }
                            onClick={() =>
                              setOpenTables((prev) => ({
                                ...prev,
                                [tableKey]: !prev[tableKey],
                              }))
                            }
                          >
                            <TreeChevron open={tableOpen} />
                            <TreeIcon kind={tableObjectKind(table.kind)} />
                            <span className="tree-label" title={table.name}>
                              {table.name}
                            </span>
                            <span className="tree-side">
                              {shouldShowIndexBadge(table) ? (
                                <span className="tree-count" title={`${indexes} 个索引`}>
                                  {indexes}
                                </span>
                              ) : null}
                              <span className="tree-meta">{table.kind}</span>
                            </span>
                          </button>
                          {tableOpen
                            ? table.columns.map((col) => (
                                <button
                                  key={`${tableKey}.${col.name}`}
                                  type="button"
                                  className={`tree-node depth-2${selectedColumn === col.name ? " selected" : ""}`}
                                  onClick={() => onSelectColumn(col.name)}
                                >
                                  <TreeIcon kind={columnObjectKind(col.primaryKey)} />
                                  <span className="tree-label" title={col.name}>
                                    {col.name}
                                  </span>
                                  <span className="tree-meta">{columnMeta(col)}</span>
                                </button>
                              ))
                            : null}
                          {tableOpen && shouldShowIndexGroup(table) ? (
                            <IndexGroup
                              table={table}
                              tableKey={tableKey}
                              open={!!openIndexGroups[indexKey]}
                              onToggle={() =>
                                setOpenIndexGroups((prev) => ({
                                  ...prev,
                                  [indexKey]: !prev[indexKey],
                                }))
                              }
                            />
                          ) : null}
                        </div>
                      );
                    })
                  : null}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
