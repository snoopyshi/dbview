import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countTables,
  indexMeta,
  shouldShowIndexBadge,
  shouldShowIndexGroup,
} from "../src/schema/objectTree.ts";
import type { SchemaDatabase, SchemaTable } from "../src/types.ts";

function table(partial: Partial<SchemaTable> & Pick<SchemaTable, "name" | "kind">): SchemaTable {
  return {
    columns: [],
    indexes: [],
    ...partial,
  };
}

const schema: SchemaDatabase = {
  name: "app",
  tables: [
    table({ name: "users", kind: "TABLE", indexes: [{ name: "PRIMARY", columns: ["id"], unique: true }] }),
    table({ name: "orders", kind: "TABLE" }),
    table({ name: "active_users", kind: "VIEW" }),
    table({
      name: "indexed_view",
      kind: "view",
      indexes: [{ name: "idx_id", columns: ["id"], unique: false }],
    }),
  ],
};

describe("object tree counts", () => {
  it("counts tables and ignores views", () => {
    assert.equal(countTables(schema), 2);
    assert.equal(countTables({ name: "empty", tables: [] }), 0);
  });

  it("shows an index badge on every table and only on views that have indexes", () => {
    const [users, orders, view, indexedView] = schema.tables;
    assert.equal(shouldShowIndexBadge(users), true);
    assert.equal(shouldShowIndexBadge(orders), true);
    assert.equal(shouldShowIndexBadge(view), false);
    assert.equal(shouldShowIndexBadge(indexedView), true);
  });

  it("omits the index group when the count is zero", () => {
    const [users, orders, view] = schema.tables;
    assert.equal(shouldShowIndexGroup(users), true);
    assert.equal(shouldShowIndexGroup(orders), false);
    assert.equal(shouldShowIndexGroup(view), false);
  });

  it("formats index columns like column meta", () => {
    assert.equal(indexMeta({ name: "PRIMARY", columns: ["id"], unique: true }), "id");
    assert.equal(
      indexMeta({ name: "uniq_email", columns: ["email", "name"], unique: true }),
      "email, name · UNIQUE",
    );
    assert.equal(indexMeta({ name: "idx_created", columns: ["created_at"], unique: false }), "created_at");
  });
});
