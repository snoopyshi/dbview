import { autocompletion } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { MySQL, sql, type SQLNamespace } from "@codemirror/lang-sql";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { cssFontFamily, clampEditorFontSize } from "./editorFont.ts";
import type { EditorSettings } from "../types";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";

export const SQL_EDITOR_PLACEHOLDER = "-- 打开连接后在此编写 SQL";

type Tone = {
  keyword: string;
  comment: string;
  string: string;
  number: string;
  literal: string;
  operator: string;
  punctuation: string;
  type: string;
  name: string;
  builtin: string;
  special: string;
};

const darkTone: Tone = {
  keyword: "#5eead4",
  comment: "#64748b",
  string: "#fcd34d",
  number: "#7dd3fc",
  literal: "#fbbf24",
  operator: "#cbd5e1",
  punctuation: "#94a3b8",
  type: "#67e8f9",
  name: "#e2e8f0",
  builtin: "#7dd3fc",
  special: "#a5f3fc",
};

const lightTone: Tone = {
  keyword: "#0f766e",
  comment: "#94a3b8",
  string: "#b45309",
  number: "#0369a1",
  literal: "#b45309",
  operator: "#334155",
  punctuation: "#64748b",
  type: "#0e7490",
  name: "#0c1222",
  builtin: "#0369a1",
  special: "#0f766e",
};

function sqlHighlight(tone: Tone) {
  return HighlightStyle.define([
    { tag: tags.keyword, color: tone.keyword },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: tone.comment, fontStyle: "italic" },
    { tag: [tags.string, tags.special(tags.string)], color: tone.string },
    { tag: tags.number, color: tone.number },
    { tag: [tags.bool, tags.null], color: tone.literal },
    { tag: tags.operator, color: tone.operator },
    { tag: [tags.punctuation, tags.paren, tags.brace, tags.squareBracket], color: tone.punctuation },
    { tag: tags.typeName, color: tone.type },
    { tag: tags.name, color: tone.name },
    { tag: tags.standard(tags.name), color: tone.builtin },
    { tag: tags.special(tags.name), color: tone.special },
  ]);
}

const darkHighlight = sqlHighlight(darkTone);
const lightHighlight = sqlHighlight(lightTone);

function chrome(connected: boolean): Extension {
  const dark = connected;
  const text = dark ? "#e2e8f0" : "#334155";
  const caret = dark ? "#e2e8f0" : "#0f766e";
  const gutter = dark ? "#64748b" : "#94a3b8";
  const gutterActive = dark ? "#cbd5e1" : "#0f766e";
  const selection = dark ? "rgba(45, 212, 191, 0.28)" : "rgba(15, 118, 110, 0.22)";
  const selectionIdle = dark ? "rgba(45, 212, 191, 0.18)" : "rgba(15, 118, 110, 0.14)";
  const activeLine = dark ? "rgba(148, 163, 184, 0.08)" : "rgba(15, 118, 110, 0.06)";

  return EditorView.theme(
    {
      "&": {
        height: "100%",
        color: text,
        backgroundColor: "transparent",
      },
      "&.cm-focused": {
        outline: "none",
      },
      ".cm-scroller": {
        lineHeight: "1.7",
        overflow: "auto",
      },
      ".cm-content": {
        caretColor: caret,
        padding: "12px 16px 12px 2px",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: caret,
      },
      ".cm-gutters": {
        backgroundColor: "transparent",
        color: gutter,
        border: "none",
        paddingLeft: "10px",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "transparent",
        color: gutterActive,
      },
      ".cm-activeLine": {
        backgroundColor: activeLine,
      },
      ".cm-selectionBackground": {
        backgroundColor: selectionIdle,
      },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
        backgroundColor: selection,
      },
      ".cm-placeholder": {
        color: "#94a3b8",
      },
      ".cm-tooltip.cm-tooltip-autocomplete": {
        border: "1px solid var(--line)",
        borderRadius: "8px",
        backgroundColor: "#fff",
        color: "#0c1222",
        boxShadow: "0 12px 30px rgba(15, 23, 42, 0.18)",
      },
      ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
        backgroundColor: "var(--teal-soft)",
        color: "var(--teal-deep)",
      },
    },
    { dark },
  );
}

export type MysqlSqlSetupOptions = {
  schema?: SQLNamespace;
  defaultSchema?: string;
};

/**
 * MySQL highlighting, line numbers, keyword/schema completion, and editing keys.
 */
export function mysqlSqlSetup(options: MysqlSqlSetupOptions = {}): Extension {
  const { schema = {}, defaultSchema } = options;
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    EditorView.lineWrapping,
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    autocompletion(),
    keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
    sql({
      dialect: MySQL,
      schema,
      defaultSchema: defaultSchema || undefined,
      upperCaseKeywords: true,
    }),
    placeholder(SQL_EDITOR_PLACEHOLDER),
    EditorView.contentAttributes.of({
      spellcheck: "false",
      "aria-label": "SQL",
    }),
  ];
}

/** Dark slate editor when connected, light dashed-editor tones when not. */
export function mysqlSqlTheme(connected: boolean): Extension {
  return [chrome(connected), syntaxHighlighting(connected ? darkHighlight : lightHighlight)];
}

/** Font family and size for every SQL tab. Reconfigured without rebuilding the syntax theme. */
export function editorFontExtension(settings: EditorSettings): Extension {
  const size = clampEditorFontSize(settings.editorFontSize);
  const family = cssFontFamily(settings.editorFontFamily);
  return EditorView.theme({
    "&.cm-editor, & .cm-scroller, & .cm-content, & .cm-gutters": {
      fontFamily: family,
      fontSize: `${size}px`,
    },
  });
}
