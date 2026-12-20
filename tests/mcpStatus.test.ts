import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mcpStatusText } from "../src/mcpStatus.ts";

describe("mcp status text", () => {
  it("says MCP is closed when the switch is off", () => {
    assert.equal(
      mcpStatusText({ enabled: false, listening: false, error: null }),
      "MCP 已关闭。",
    );
  });

  it("says MCP is listening when enabled and bound", () => {
    assert.equal(
      mcpStatusText({ enabled: true, listening: true, error: null }),
      "MCP 正在监听本机地址。",
    );
  });

  it("shows the start error when enabled but not listening", () => {
    assert.equal(
      mcpStatusText({ enabled: true, listening: false, error: "无法启动 MCP 服务: address in use" }),
      "MCP 未启动：无法启动 MCP 服务: address in use",
    );
  });
});
