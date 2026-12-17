import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasTextSelection, sqlToRun } from "../src/editor/sqlToRun.ts";

const DOC = "SELECT 1;\nSELECT 2;";

describe("sqlToRun", () => {
  it("returns the full document when there is no selection", () => {
    assert.equal(sqlToRun(DOC, 0, 0), DOC);
    assert.equal(sqlToRun(DOC, 4, 4), DOC);
  });

  it("returns the selected slice when a range is selected", () => {
    assert.equal(sqlToRun(DOC, 0, 8), "SELECT 1");
    assert.equal(sqlToRun(DOC, 10, 18), "SELECT 2");
  });

  it("accepts a reversed range", () => {
    assert.equal(sqlToRun(DOC, 8, 0), "SELECT 1");
  });

  it("keeps whitespace-only selections so the caller can decide they are not runnable", () => {
    const spaced = "SELECT 1;   ";
    assert.equal(sqlToRun(spaced, 9, 12), "   ");
    assert.equal(sqlToRun(spaced, 9, 12).trim().length, 0);
  });

  it("returns an empty document unchanged", () => {
    assert.equal(sqlToRun("", 0, 0), "");
  });
});

describe("hasTextSelection", () => {
  it("is false for a caret and true for any non-empty range", () => {
    assert.equal(hasTextSelection(0, 0), false);
    assert.equal(hasTextSelection(3, 3), false);
    assert.equal(hasTextSelection(0, 1), true);
    assert.equal(hasTextSelection(5, 2), true);
  });
});
