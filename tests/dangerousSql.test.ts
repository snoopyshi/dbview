import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findDangerousStatements, isDangerousStatement } from "../src/sql/dangerousSql.ts";

describe("isDangerousStatement", () => {
  it("flags DROP TRUNCATE ALTER DELETE", () => {
    assert.equal(isDangerousStatement("DROP TABLE t"), true);
    assert.equal(isDangerousStatement("truncate table t"), true);
    assert.equal(isDangerousStatement("ALTER TABLE t ADD c INT"), true);
    assert.equal(isDangerousStatement("DELETE FROM t WHERE id = 1"), true);
  });

  it("flags UPDATE without WHERE", () => {
    assert.equal(isDangerousStatement("UPDATE t SET a = 1"), true);
    assert.equal(isDangerousStatement("update users set name = 'x'"), true);
  });

  it("allows UPDATE with WHERE", () => {
    assert.equal(isDangerousStatement("UPDATE t SET a = 1 WHERE id = 1"), false);
    assert.equal(isDangerousStatement("UPDATE t SET a = 'where' WHERE id = 1"), false);
  });

  it("ignores WHERE inside strings for UPDATE detection", () => {
    assert.equal(isDangerousStatement("UPDATE t SET note = 'no WHERE here'"), true);
  });

  it("allows SELECT and safe DML-looking comments", () => {
    assert.equal(isDangerousStatement("SELECT * FROM t"), false);
    assert.equal(isDangerousStatement("-- DROP TABLE t\nSELECT 1"), false);
    assert.equal(isDangerousStatement("/* DELETE FROM t */ SELECT 1"), false);
  });

  it("skips leading comments before the verb", () => {
    assert.equal(isDangerousStatement("/* x */ DROP TABLE t"), true);
    assert.equal(isDangerousStatement("-- hi\nDELETE FROM t"), true);
  });
});

describe("findDangerousStatements", () => {
  it("returns only matching statements from a list", () => {
    assert.deepEqual(
      findDangerousStatements(["SELECT 1", "DROP TABLE t", "UPDATE t SET a = 1 WHERE id = 1"]),
      ["DROP TABLE t"],
    );
  });
});
