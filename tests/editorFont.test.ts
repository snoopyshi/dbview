import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cssFontFamily,
  DEFAULT_EDITOR_FONT_SIZE,
  MAX_EDITOR_FONT_SIZE,
  MIN_EDITOR_FONT_SIZE,
  normalizeEditorSettings,
} from "../src/editor/editorFont.ts";

describe("editor font settings", () => {
  it("uses the built-in mono stack when no family is chosen", () => {
    assert.equal(
      cssFontFamily(""),
      "var(--mono), ui-monospace, SFMono-Regular, Menlo, monospace",
    );
    assert.equal(normalizeEditorSettings(null).editorFontSize, DEFAULT_EDITOR_FONT_SIZE);
    assert.equal(normalizeEditorSettings({}).editorFontFamily, "");
  });

  it("quotes a chosen family and clamps the size", () => {
    assert.equal(
      cssFontFamily('  JetBrains Mono"  '),
      '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    );
    const normalized = normalizeEditorSettings({
      editorFontFamily: " Menlo ",
      editorFontSize: 9.4,
    });
    assert.equal(normalized.editorFontFamily, "Menlo");
    assert.equal(normalized.editorFontSize, MIN_EDITOR_FONT_SIZE);
    assert.equal(
      normalizeEditorSettings({ editorFontSize: 80 }).editorFontSize,
      MAX_EDITOR_FONT_SIZE,
    );
  });
});
