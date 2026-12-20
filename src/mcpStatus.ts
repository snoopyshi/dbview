export type McpStatusInput = {
  enabled: boolean;
  listening: boolean;
  error: string | null;
};

export function mcpStatusText(info: McpStatusInput): string {
  if (!info.enabled) {
    return "MCP 已关闭。";
  }
  if (info.listening) {
    return "MCP 正在监听本机地址。";
  }
  if (info.error) {
    return `MCP 未启动：${info.error}`;
  }
  return "MCP 尚未开始监听。";
}
