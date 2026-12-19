import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isQueryCancelled, isSessionLost } from "../src/sql/queryCancel.ts";

describe("query cancel classification", () => {
  it("treats MySQL 1317 as cancel success, not connection loss", () => {
    const message = "1317: Query execution was interrupted";
    assert.equal(isQueryCancelled(message), true);
    assert.equal(isSessionLost(message), false);
  });

  it("still treats gone-away errors as connection loss", () => {
    assert.equal(isQueryCancelled("2006: MySQL server has gone away"), false);
    assert.equal(isSessionLost("2006: MySQL server has gone away"), true);
    assert.equal(isSessionLost("2013: Lost connection to MySQL server during query"), true);
  });

  it("does not treat a restored retry prompt as connection loss", () => {
    assert.equal(isSessionLost("连接已恢复，请重新执行"), false);
  });
});
