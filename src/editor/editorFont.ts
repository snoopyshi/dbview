import type { EditorSettings } from "../types";

export const DEFAULT_EDITOR_FONT_SIZE = 13;
export const MIN_EDITOR_FONT_SIZE = 10;
export const MAX_EDITOR_FONT_SIZE = 32;
const MAX_FAMILY_CHARS = 200;

export const DEFAULT_EDITOR_FONT: EditorSettings = {
  editorFontFamily: "",
  editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
};

export function clampEditorFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_EDITOR_FONT_SIZE;
  return Math.min(MAX_EDITOR_FONT_SIZE, Math.max(MIN_EDITOR_FONT_SIZE, Math.round(size)));
}

export function cleanEditorFontFamily(family: unknown): string {
  if (typeof family !== "string") return "";
  return family
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, MAX_FAMILY_CHARS);
}

export function normalizeEditorSettings(
  settings: Partial<EditorSettings> | null | undefined,
): EditorSettings {
  return {
    editorFontFamily: cleanEditorFontFamily(settings?.editorFontFamily),
    editorFontSize: clampEditorFontSize(settings?.editorFontSize ?? DEFAULT_EDITOR_FONT_SIZE),
  };
}

/** CSS font-family for the SQL editor. Empty family keeps the built-in mono stack. */
export function cssFontFamily(family: string): string {
  const fallback = "var(--mono), ui-monospace, SFMono-Regular, Menlo, monospace";
  const cleaned = cleanEditorFontFamily(family).replace(/["\\]/g, "");
  if (!cleaned) return fallback;
  return `"${cleaned}", ui-monospace, SFMono-Regular, Menlo, monospace`;
}
