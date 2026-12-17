const CONNECT_TIMEOUT_MARKER = "connection timed out after";

export function isConnectTimeout(message: string): boolean {
  return message.includes(CONNECT_TIMEOUT_MARKER) && message.trimEnd().endsWith("s");
}

export function connectTimeoutSummary(): string {
  return "连接超时（30s）";
}
