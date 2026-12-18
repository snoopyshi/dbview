/** Synchronous guard so a shortcut and the toolbar cannot start two runs in one turn. */
export type ExecutionGate = {
  pending: boolean;
  running: boolean;
};

export function createExecutionGate(): ExecutionGate {
  return { pending: false, running: false };
}

/** Claim the single execution stream. False when disconnected or already claimed. */
export function tryBeginExecution(gate: ExecutionGate, connected: boolean): boolean {
  if (!connected || gate.pending || gate.running) return false;
  gate.pending = true;
  return true;
}

/** Move a claimed stream into the running state. False if a run is already in flight. */
export function beginRunning(gate: ExecutionGate): boolean {
  if (gate.running) return false;
  gate.pending = true;
  gate.running = true;
  return true;
}

export function endExecution(gate: ExecutionGate): void {
  gate.pending = false;
  gate.running = false;
}
