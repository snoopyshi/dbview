import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MySQL, sql } from "@codemirror/lang-sql";
import { highlightingFor, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { SQL_EDITOR_PLACEHOLDER, mysqlSqlSetup, mysqlSqlTheme } from "../src/editor/mysqlSql.ts";

function editorState(connected: boolean, doc = "SELECT id FROM users WHERE name = 'a'; # note") {
  return EditorState.create({
    doc,
    extensions: [mysqlSqlSetup(), mysqlSqlTheme(connected)],
  });
}

function contentAttr(state: EditorState, name: string): string | undefined {
  for (const source of state.facet(EditorView.contentAttributes)) {
    if (typeof source === "function") continue;
    const value = source[name];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function nodeTexts(state: EditorState, nodeName: string): string[] {
  const doc = state.doc.toString();
  const found: string[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === nodeName) found.push(doc.slice(node.from, node.to));
    },
  });
  return found;
}

describe("mysql SQL editor extensions", () => {
  it("parses MySQL keywords, strings, and hash comments", () => {
    const state = editorState(true);
    assert.ok(nodeTexts(state, "Keyword").includes("SELECT"));
    assert.ok(nodeTexts(state, "Keyword").includes("FROM"));
    assert.ok(nodeTexts(state, "Keyword").includes("WHERE"));
    assert.deepEqual(nodeTexts(state, "String"), ["'a'"]);
    assert.deepEqual(nodeTexts(state, "LineComment"), ["# note"]);
  });

  it("follows the MySQL rule that -- starts a comment only after whitespace", () => {
    const state = editorState(true, "SELECT 1 -- note\nSELECT 2 --note");
    const comments = nodeTexts(state, "LineComment");
    assert.ok(comments.some((comment) => comment.startsWith("--") && comment.includes("note")));
    assert.equal(comments.some((comment) => comment.includes("--note")), false);
  });

  it("registers keyword completion via the MySQL sql() language support", () => {
    const state = editorState(true, "SELECT 1");
    assert.ok(state.languageDataAt("autocomplete", 1).length > 0);

    const baseline = EditorState.create({
      doc: "SELECT 1",
      extensions: sql({ dialect: MySQL }),
    });
    assert.ok(baseline.languageDataAt("autocomplete", 1).length > 0);
  });

  it("styles keywords differently in the connected and disconnected themes", () => {
    const dark = highlightingFor(editorState(true), [tags.keyword]);
    const light = highlightingFor(editorState(false), [tags.keyword]);
    assert.equal(typeof dark, "string");
    assert.equal(typeof light, "string");
    assert.ok(dark);
    assert.ok(light);
    assert.notEqual(dark, light);
  });

  it("shows the existing placeholder and disables spellcheck", () => {
    const state = editorState(false, "");
    assert.equal(contentAttr(state, "aria-placeholder"), SQL_EDITOR_PLACEHOLDER);
    assert.equal(SQL_EDITOR_PLACEHOLDER, "-- 打开连接后在此编写 SQL");
    assert.equal(contentAttr(state, "spellcheck"), "false");
  });
});
