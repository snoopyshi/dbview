import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  beginRunning,
  createExecutionGate,
  endExecution,
  tryBeginExecution,
} from "../src/sql/executionGate.ts";

describe("execution gate", () => {
  it("refuses a second claim while a run or confirm dialog is open", () => {
    const gate = createExecutionGate();
    assert.equal(tryBeginExecution(gate, false), false);
    assert.equal(gate.pending, false);

    assert.equal(tryBeginExecution(gate, true), true);
    assert.equal(tryBeginExecution(gate, true), false);
    assert.equal(beginRunning(gate), true);
    assert.equal(beginRunning(gate), false);
    assert.equal(tryBeginExecution(gate, true), false);

    endExecution(gate);
    assert.equal(tryBeginExecution(gate, true), true);
    endExecution(gate);
  });

  it("lets a confirmed dialog move into the running state once", () => {
    const gate = createExecutionGate();
    assert.equal(tryBeginExecution(gate, true), true);
    assert.equal(gate.running, false);
    assert.equal(beginRunning(gate), true);
    assert.equal(gate.running, true);
    endExecution(gate);
    assert.deepEqual(gate, createExecutionGate());
  });
});