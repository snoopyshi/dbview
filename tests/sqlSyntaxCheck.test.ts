import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkSqlSyntax } from "../src/sql/sqlSyntaxCheck.ts";

const CREATE_OK = `CREATE table demo1.sns_user (
  id BIGINT primary key AUTO_INCREMENT comment '自增主键',
  user_name VARCHAR(64) null COMMENT '用户名称',
  email VARCHAR(32) null COMMENT '邮箱',
  phone VARCHAR(64) null COMMENT '手机号码',
  create_time DATETIME null COMMENT '创建时间',
  update_time DATETIME null COMMENT '更新时间',
  INDEX idx(user_name)
) COMMENT '用户表';`;

describe("checkSqlSyntax", () => {
  it("accepts a valid CREATE TABLE", async () => {
    const result = await checkSqlSyntax(CREATE_OK, 0, 0);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.statementCount, 1);
  });

  it("rejects a misspelled SELECT and points at the bad keyword", async () => {
    const sql = "SELEC id FROM users";
    const result = await checkSqlSyntax(sql, 0, 0);
    assert.equal(result.ok, false);
    if (result.ok || result.empty) return;
    assert.equal(result.issue.statementIndex, 1);
    assert.equal(result.issue.line, 1);
    assert.equal(result.issue.column, 1);
    assert.equal(sql.slice(result.issue.from, result.issue.to), "SELEC");
    assert.match(result.issue.message, /SELEC/);
  });

  it("rejects an incomplete CREATE TABLE", async () => {
    const result = await checkSqlSyntax("CREATE table demo1.sns_user ( id BIGINT", 0, 0);
    assert.equal(result.ok, false);
    if (result.ok || result.empty) return;
    assert.equal(result.issue.statementIndex, 1);
    assert.ok(result.issue.message.length > 0);
  });

  it("rejects EXPLAIN CREATE", async () => {
    const result = await checkSqlSyntax("EXPLAIN CREATE table demo1.sns_user (id BIGINT)", 0, 0);
    assert.equal(result.ok, false);
    if (result.ok || result.empty) return;
    assert.match(result.issue.message, /CREATE/);
  });

  it("reports the first bad statement in a batch and maps its document offset", async () => {
    const sql = "SELECT 1;\n  SELEC id FROM users;\nSELECT 2;";
    const result = await checkSqlSyntax(sql, 0, 0);
    assert.equal(result.ok, false);
    if (result.ok || result.empty) return;
    assert.equal(result.issue.statementIndex, 2);
    assert.equal(result.issue.line, 2);
    assert.equal(result.issue.column, 3);
    assert.equal(sql.slice(result.issue.from, result.issue.to), "SELEC");
  });

  it("checks only the selected slice and returns document offsets", async () => {
    const sql = "SELECT 1;\nSELEC id FROM users;";
    const from = sql.lastIndexOf("SELEC");
    const to = sql.length;
    const result = await checkSqlSyntax(sql, from, to);
    assert.equal(result.ok, false);
    if (result.ok || result.empty) return;
    assert.equal(result.issue.statementIndex, 1);
    assert.equal(result.issue.from, from);
    assert.equal(sql.slice(result.issue.from, result.issue.to), "SELEC");
  });

  it("treats blank text as empty", async () => {
    const result = await checkSqlSyntax("  \n  ", 0, 0);
    assert.deepEqual(result, { ok: false, empty: true });
  });
});
