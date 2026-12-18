import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { sqlToRun } from "./sqlToRun.ts";

/** CodeMirror Mod is ⌘ on macOS and Ctrl on Windows and Linux. */
export const RUN_SQL_SHORTCUT = "Mod-Enter";

export function runnableSql(doc: string, from: number, to: number): string | null {
  const text = sqlToRun(doc, from, to);
  return text.trim() ? text : null;
}

/**
 * Run the current selection, or the whole document when the selection is empty.
 * The handler should return true when the key is consumed, including while a run is already in flight.
 */
export function runSqlKeymap(run: (view: EditorView) => boolean): Extension {
  return Prec.high(
    keymap.of([
      {
        key: RUN_SQL_SHORTCUT,
        preventDefault: true,
        stopPropagation: true,
        run,
      },
    ]),
  );
}
