#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    Normal,
    Squote,
    Dquote,
    Btick,
    Line,
    Block,
}

fn is_ident_start(ch: char) -> bool {
    ch.is_ascii_alphabetic() || ch == '_'
}

fn is_ident_continue(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

/// Collect identifier tokens outside strings and comments, with parenthesis depth.
fn significant_tokens(sql: &str) -> Vec<(String, i32)> {
    let chars: Vec<char> = sql.chars().collect();
    let mut tokens = Vec::new();
    let mut token = String::new();
    let mut depth = 0;
    let mut index = 0;
    let mut mode = Mode::Normal;

    let flush = |token: &mut String, depth: i32, tokens: &mut Vec<(String, i32)>| {
        if token.is_empty() {
            return;
        }
        tokens.push((token.to_ascii_uppercase(), depth));
        token.clear();
    };

    while index < chars.len() {
        let ch = chars[index];
        let next = chars.get(index + 1).copied();

        if mode == Mode::Line {
            if ch == '\n' {
                mode = Mode::Normal;
            }
            index += 1;
            continue;
        }

        if mode == Mode::Block {
            if ch == '*' && next == Some('/') {
                index += 2;
                mode = Mode::Normal;
                continue;
            }
            index += 1;
            continue;
        }

        if matches!(mode, Mode::Squote | Mode::Dquote | Mode::Btick) {
            let quote = match mode {
                Mode::Squote => '\'',
                Mode::Dquote => '"',
                _ => '`',
            };
            if ch == '\\' && index + 1 < chars.len() {
                index += 2;
                continue;
            }
            if ch == quote {
                if next == Some(quote) {
                    index += 2;
                    continue;
                }
                mode = Mode::Normal;
            }
            index += 1;
            continue;
        }

        if ch == '-' && next == Some('-') {
            let after = chars.get(index + 2).copied();
            if after.is_none()
                || after == Some('\n')
                || after == Some('\r')
                || after.is_some_and(char::is_whitespace)
            {
                flush(&mut token, depth, &mut tokens);
                mode = Mode::Line;
                index += 2;
                continue;
            }
        }

        if ch == '#' {
            flush(&mut token, depth, &mut tokens);
            mode = Mode::Line;
            index += 1;
            continue;
        }

        if ch == '/' && next == Some('*') {
            flush(&mut token, depth, &mut tokens);
            mode = Mode::Block;
            index += 2;
            continue;
        }

        if ch == '\'' {
            flush(&mut token, depth, &mut tokens);
            mode = Mode::Squote;
            index += 1;
            continue;
        }
        if ch == '"' {
            flush(&mut token, depth, &mut tokens);
            mode = Mode::Dquote;
            index += 1;
            continue;
        }
        if ch == '`' {
            flush(&mut token, depth, &mut tokens);
            mode = Mode::Btick;
            index += 1;
            continue;
        }

        if ch == '(' {
            flush(&mut token, depth, &mut tokens);
            depth += 1;
            index += 1;
            continue;
        }
        if ch == ')' {
            flush(&mut token, depth, &mut tokens);
            depth = (depth - 1).max(0);
            index += 1;
            continue;
        }

        if is_ident_start(ch) {
            token.push(ch);
            index += 1;
            continue;
        }
        if !token.is_empty() && is_ident_continue(ch) {
            token.push(ch);
            index += 1;
            continue;
        }

        flush(&mut token, depth, &mut tokens);
        index += 1;
    }

    flush(&mut token, depth, &mut tokens);
    tokens
}

fn top_level_tokens(sql: &str) -> Vec<String> {
    significant_tokens(sql)
        .into_iter()
        .filter(|(_, depth)| *depth == 0)
        .map(|(token, _)| token)
        .collect()
}

fn with_main_verb(tokens: &[String]) -> Option<&str> {
    tokens.iter().skip(1).find_map(|token| match token.as_str() {
        "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "REPLACE" | "CREATE" | "ALTER" | "DROP"
        | "TRUNCATE" => Some(token.as_str()),
        _ => None,
    })
}

/// Return Ok(()) when MCP may execute this single statement.
pub fn ensure_mcp_statement_allowed(sql: &str) -> Result<(), String> {
    let tokens = top_level_tokens(sql);
    let Some(first) = tokens.first().map(String::as_str) else {
        return Err("SQL 不能为空".into());
    };

    match first {
        "SELECT" | "SHOW" | "DESCRIBE" | "DESC" | "EXPLAIN" | "INSERT" => Ok(()),
        "UPDATE" => {
            if tokens.iter().any(|token| token == "WHERE") {
                Ok(())
            } else {
                Err("MCP 拒绝没有 WHERE 的 UPDATE".into())
            }
        }
        "WITH" => match with_main_verb(&tokens) {
            Some("SELECT") => Ok(()),
            Some(verb) => Err(format!("MCP 只允许 WITH ... SELECT，收到 WITH ... {verb}")),
            None => Err("MCP 只允许 WITH ... SELECT".into()),
        },
        other => Err(format!("MCP 不允许执行 {other} 语句")),
    }
}

pub fn ensure_mcp_sql_allowed(statements: &[String]) -> Result<(), String> {
    if statements.is_empty() {
        return Err("没有可执行的语句".into());
    }
    for (index, statement) in statements.iter().enumerate() {
        ensure_mcp_statement_allowed(statement).map_err(|err| {
            format!("语句 {} 被拒绝: {err}", index + 1)
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_read_insert_and_update_with_where() {
        for sql in [
            "SELECT id FROM users",
            "SHOW TABLES",
            "DESCRIBE users",
            "DESC users",
            "EXPLAIN SELECT 1",
            "WITH x AS (SELECT 1 AS id) SELECT id FROM x",
            "INSERT INTO t (id) VALUES (1)",
            "UPDATE t SET name = 'a' WHERE id = 1",
            "-- comment\nSELECT 1",
        ] {
            ensure_mcp_statement_allowed(sql).unwrap_or_else(|err| panic!("{sql}: {err}"));
        }
    }

    #[test]
    fn rejects_update_without_where_delete_and_ddl() {
        assert!(ensure_mcp_statement_allowed("UPDATE t SET name = 'a'").is_err());
        assert!(ensure_mcp_statement_allowed("DELETE FROM t WHERE id = 1").is_err());
        assert!(ensure_mcp_statement_allowed("DROP TABLE t").is_err());
        assert!(ensure_mcp_statement_allowed("CREATE TABLE t (id INT)").is_err());
        assert!(ensure_mcp_statement_allowed("WITH x AS (SELECT 1) UPDATE t SET a = 1 WHERE id = 1").is_err());
        assert!(ensure_mcp_statement_allowed("UPDATE t SET note = 'no WHERE here'").is_err());
    }

    #[test]
    fn rejects_batch_if_any_statement_is_disallowed() {
        let statements = vec![
            "SELECT 1".into(),
            "DELETE FROM t WHERE id = 1".into(),
        ];
        let err = ensure_mcp_sql_allowed(&statements).unwrap_err();
        assert!(err.contains("语句 2"), "{err}");
    }
}
