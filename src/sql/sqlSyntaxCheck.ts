import { hasTextSelection, sqlToRun } from "../editor/sqlToRun.ts";
import { splitSqlRanges } from "./splitSql.ts";

export type SqlSyntaxIssue = {
  statementIndex: number;
  message: string;
  from: number;
  to: number;
  line: number;
  column: number;
};

export type SqlSyntaxCheckResult =
  | { ok: true; statementCount: number }
  | { ok: false; empty: true }
  | { ok: false; empty: false; statementCount: number; issue: SqlSyntaxIssue };

type MysqlParser = {
  validate: (sql: string) => Array<{
    startLine: number;
    endLine: number;
    startColumn: number;
    endColumn: number;
    message: string;
  }>;
};

let parserPromise: Promise<MysqlParser> | null = null;

async function loadMysqlParser(): Promise<MysqlParser> {
  if (!parserPromise) {
    parserPromise = import("dt-sql-parser").then(({ MySQL }) => new MySQL());
  }
  return parserPromise;
}

function offsetAt(text: string, line: number, column: number): number {
  let offset = 0;
  let currentLine = 1;
  while (currentLine < line) {
    const nextBreak = text.indexOf("\n", offset);
    if (nextBreak < 0) return text.length;
    offset = nextBreak + 1;
    currentLine += 1;
  }
  return Math.min(text.length, offset + Math.max(0, column - 1));
}

function lineColumnAt(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const end = Math.min(Math.max(offset, 0), text.length);
  for (let index = 0; index < end; index += 1) {
    if (text[index] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

/** Syntax-only check of the runnable SQL. Does not contact the database. */
export async function checkSqlSyntax(
  doc: string,
  from: number,
  to: number,
): Promise<SqlSyntaxCheckResult> {
  const text = sqlToRun(doc, from, to);
  if (!text.trim()) return { ok: false, empty: true };

  const statements = splitSqlRanges(text);
  if (statements.length === 0) return { ok: false, empty: true };

  const parser = await loadMysqlParser();
  const base = hasTextSelection(from, to) ? Math.min(from, to) : 0;

  for (let index = 0; index < statements.length; index += 1) {
    const statement = statements[index];
    const errors = parser.validate(statement.text);
    const error = errors[0];
    if (!error) continue;

    const localFrom = offsetAt(statement.text, error.startLine, error.startColumn);
    const localTo = offsetAt(statement.text, error.endLine, error.endColumn);
    const issueFrom = base + statement.from + localFrom;
    const issueTo = Math.max(issueFrom + 1, base + statement.from + localTo);
    const position = lineColumnAt(doc, issueFrom);
    return {
      ok: false,
      empty: false,
      statementCount: statements.length,
      issue: {
        statementIndex: index + 1,
        message: error.message,
        from: issueFrom,
        to: Math.min(doc.length, issueTo),
        line: position.line,
        column: position.column,
      },
    };
  }

  return { ok: true, statementCount: statements.length };
}
