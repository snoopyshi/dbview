import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { schemaToSqlNamespace } from "../src/editor/schemaCompletion.ts";
import type { SchemaDatabase } from "../src/types.ts";

const schema: SchemaDatabase[] = [
  {
    name: "app",
    tables: [
      {
        name: "users",
        kind: "TABLE",
        columns: [
          { name: "id", dataType: "int", nullable: false, primaryKey: true },
          { name: "email", dataType: "varchar", nullable: false, primaryKey: false },
        ],
        indexes: [{ name: "idx_email", columns: ["email"], unique: true }],
      },
    ],
  },
];

describe("schemaToSqlNamespace", () => {
  it("maps databases to tables to column name lists", () => {
    assert.deepEqual(schemaToSqlNamespace(schema), {
      app: {
        users: ["id", "email"],
      },
    });
  });

  it("returns an empty object for null/empty schema", () => {
    assert.deepEqual(schemaToSqlNamespace(null), {});
    assert.deepEqual(schemaToSqlNamespace([]), {});
  });
});
