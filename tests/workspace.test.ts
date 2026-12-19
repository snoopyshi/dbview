import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SQL } from "../src/mock/data.ts";
import { restoreWorkspaceTabs } from "../src/workspace.ts";

describe("workspace restore", () => {
  it("falls back to the default single tab when the payload is missing", () => {
    const restored = restoreWorkspaceTabs(null);
    assert.equal(restored.tabs.length, 1);
    assert.equal(restored.tabs[0].sql, DEFAULT_SQL);
    assert.equal(restored.activeTabId, restored.tabs[0].id);
    assert.deepEqual(restored.tabs[0].resultView, { kind: "empty" });
  });

  it("restores tab ids, titles, SQL, and the active tab without results", () => {
    const restored = restoreWorkspaceTabs({
      tabs: [
        { id: "query-2", title: "报表", sql: "SELECT 2" },
        { id: "query-1", title: "查询 1", sql: "SELECT 1" },
      ],
      activeTabId: "query-1",
    });
    assert.deepEqual(
      restored.tabs.map((tab) => ({ id: tab.id, title: tab.title, sql: tab.sql })),
      [
        { id: "query-2", title: "报表", sql: "SELECT 2" },
        { id: "query-1", title: "查询 1", sql: "SELECT 1" },
      ],
    );
    assert.equal(restored.activeTabId, "query-1");
    assert.deepEqual(restored.tabs[0].resultView, { kind: "empty" });
    assert.deepEqual(restored.tabs[1].resultView, { kind: "empty" });
  });

  it("falls back to the default tab when the payload is empty or corrupt", () => {
    const empty = restoreWorkspaceTabs({ tabs: [], activeTabId: "query-1" });
    assert.equal(empty.tabs.length, 1);
    assert.equal(empty.tabs[0].sql, DEFAULT_SQL);

    const badActive = restoreWorkspaceTabs({
      tabs: [{ id: "query-9", title: "保留", sql: "SELECT 9" }],
      activeTabId: "missing",
    });
    assert.equal(badActive.activeTabId, "query-9");
  });
});
