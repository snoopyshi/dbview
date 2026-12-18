import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EditorState } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { RUN_SQL_SHORTCUT, runSqlKeymap, runnableSql } from "../src/editor/runSqlKeymap.ts";

describe("run SQL shortcut", () => {
  it("uses the selection when there is one, otherwise the document", () => {
    assert.equal(runnableSql("SELECT 1;\nSELECT 2;", 0, 8), "SELECT 1");
    assert.equal(runnableSql("SELECT 1;", 0, 0), "SELECT 1;");
    assert.equal(runnableSql("   ", 0, 0), null);
  });

  it("binds Mod-Enter ahead of the default keymap", () => {
    const seen: string[] = [];
    const state = EditorState.create({
      doc: "SELECT 1;\nSELECT 2;",
      selection: { anchor: 0, head: 8 },
      extensions: [
        runSqlKeymap((view) => {
          seen.push(view.state.doc.sliceString(view.state.selection.main.from, view.state.selection.main.to));
          return true;
        }),
      ],
    });
    const binding = state.facet(keymap).flat().find((item) => item.key === RUN_SQL_SHORTCUT);
    assert.ok(binding?.run);
    assert.equal(binding.preventDefault, true);
    assert.equal(binding.stopPropagation, true);
    const handled = binding.run({ state } as EditorView, {} as KeyboardEvent);
    assert.equal(handled, true);
    assert.deepEqual(seen, ["SELECT 1"]);
  });
});
