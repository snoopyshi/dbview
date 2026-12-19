export function isQueryCancelled(message: string): boolean {
  return message.startsWith("1317:");
}

export function sessionRestored(message: string): boolean {
  return message.includes("连接已恢复，请重新执行");
}

export function isSessionLost(message: string): boolean {
  if (sessionRestored(message) || isQueryCancelled(message)) {
    return false;
  }
  const lower = message.toLowerCase();
  return (
    message.includes("当前没有打开的连接") ||
    lower.includes("gone away") ||
    lower.includes("lost connection") ||
    message.startsWith("2006:") ||
    message.startsWith("2013:")
  );
}
