export type SqlStatementRange = {
  text: string;
  from: number;
  to: number;
};

function pushTrimmed(statements: SqlStatementRange[], raw: string, origin: number) {
  const text = raw.trim();
  if (!text) return;
  const leading = raw.length - raw.trimStart().length;
  const from = origin + leading;
  statements.push({ text, from, to: from + text.length });
}

export function splitSqlRanges(sql: string): SqlStatementRange[] {
  const statements: SqlStatementRange[] = [];
  let current = "";
  let currentStart = 0;
  let index = 0;

  type Mode = "normal" | "squote" | "dquote" | "btick" | "line" | "block";
  let mode: Mode = "normal";

  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];

    if (mode === "line") {
      current += char;
      if (char === "\n") mode = "normal";
      index += 1;
      continue;
    }

    if (mode === "block") {
      current += char;
      if (char === "*" && next === "/") {
        current += "/";
        index += 2;
        mode = "normal";
        continue;
      }
      index += 1;
      continue;
    }

    if (mode === "squote" || mode === "dquote" || mode === "btick") {
      const quote = mode === "squote" ? "'" : mode === "dquote" ? '"' : "`";
      if (char === "\\" && index + 1 < sql.length) {
        current += char + sql[index + 1];
        index += 2;
        continue;
      }
      current += char;
      if (char === quote) {
        if (sql[index + 1] === quote) {
          current += quote;
          index += 2;
          continue;
        }
        mode = "normal";
      }
      index += 1;
      continue;
    }

    if (char === "-" && next === "-") {
      const after = sql[index + 2];
      if (after === undefined || after === "\n" || after === "\r" || /\s/.test(after)) {
        mode = "line";
        current += "--";
        index += 2;
        continue;
      }
    }

    if (char === "#") {
      mode = "line";
      current += char;
      index += 1;
      continue;
    }

    if (char === "/" && next === "*") {
      mode = "block";
      current += "/*";
      index += 2;
      continue;
    }

    if (char === "'") {
      mode = "squote";
      current += char;
      index += 1;
      continue;
    }
    if (char === '"') {
      mode = "dquote";
      current += char;
      index += 1;
      continue;
    }
    if (char === "`") {
      mode = "btick";
      current += char;
      index += 1;
      continue;
    }

    if (char === ";") {
      pushTrimmed(statements, current, currentStart);
      current = "";
      index += 1;
      currentStart = index;
      continue;
    }

    current += char;
    index += 1;
  }

  pushTrimmed(statements, current, currentStart);
  return statements;
}

export function splitSql(sql: string): string[] {
  return splitSqlRanges(sql).map((statement) => statement.text);
}
