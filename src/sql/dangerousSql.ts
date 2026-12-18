/** Detect statements that should require confirmation before execute. */

type Mode = "normal" | "squote" | "dquote" | "btick" | "line" | "block";

function scanSignificant(sql: string): { verb: string; hasWhere: boolean } {
  let index = 0;
  let mode: Mode = "normal";
  let verb = "";
  let collectingVerb = true;
  let hasWhere = false;
  let token = "";

  const flushToken = () => {
    if (!token) return;
    const upper = token.toUpperCase();
    if (collectingVerb) {
      verb = upper;
      collectingVerb = false;
    } else if (upper === "WHERE") {
      hasWhere = true;
    }
    token = "";
  };

  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];

    if (mode === "line") {
      if (char === "\n") mode = "normal";
      index += 1;
      continue;
    }

    if (mode === "block") {
      if (char === "*" && next === "/") {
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
        index += 2;
        continue;
      }
      if (char === quote) {
        if (sql[index + 1] === quote) {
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
        flushToken();
        mode = "line";
        index += 2;
        continue;
      }
    }

    if (char === "#") {
      flushToken();
      mode = "line";
      index += 1;
      continue;
    }

    if (char === "/" && next === "*") {
      flushToken();
      mode = "block";
      index += 2;
      continue;
    }

    if (char === "'") {
      flushToken();
      mode = "squote";
      index += 1;
      continue;
    }
    if (char === '"') {
      flushToken();
      mode = "dquote";
      index += 1;
      continue;
    }
    if (char === "`") {
      flushToken();
      mode = "btick";
      index += 1;
      continue;
    }

    if (/[A-Za-z_]/.test(char)) {
      token += char;
      index += 1;
      continue;
    }

    flushToken();
    index += 1;
  }

  flushToken();
  return { verb, hasWhere };
}

const ALWAYS_DANGEROUS = new Set(["DROP", "TRUNCATE", "ALTER", "DELETE"]);

export function isDangerousStatement(sql: string): boolean {
  const { verb, hasWhere } = scanSignificant(sql);
  if (!verb) return false;
  if (ALWAYS_DANGEROUS.has(verb)) return true;
  if (verb === "UPDATE" && !hasWhere) return true;
  return false;
}

export function findDangerousStatements(statements: string[]): string[] {
  return statements.filter(isDangerousStatement);
}
