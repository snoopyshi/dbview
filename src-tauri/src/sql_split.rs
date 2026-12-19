/// Split MySQL statements with the same rules as the workbench editor.
pub fn split_sql(sql: &str) -> Vec<String> {
    let chars: Vec<char> = sql.chars().collect();
    let mut statements = Vec::new();
    let mut current = String::new();
    let mut index = 0;

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Mode {
        Normal,
        Squote,
        Dquote,
        Btick,
        Line,
        Block,
    }
    let mut mode = Mode::Normal;

    while index < chars.len() {
        let ch = chars[index];
        let next = chars.get(index + 1).copied();

        if mode == Mode::Line {
            current.push(ch);
            if ch == '\n' {
                mode = Mode::Normal;
            }
            index += 1;
            continue;
        }

        if mode == Mode::Block {
            current.push(ch);
            if ch == '*' && next == Some('/') {
                current.push('/');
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
                current.push(ch);
                current.push(chars[index + 1]);
                index += 2;
                continue;
            }
            current.push(ch);
            if ch == quote {
                if next == Some(quote) {
                    current.push(quote);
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
                mode = Mode::Line;
                current.push('-');
                current.push('-');
                index += 2;
                continue;
            }
        }

        if ch == '#' {
            mode = Mode::Line;
            current.push(ch);
            index += 1;
            continue;
        }

        if ch == '/' && next == Some('*') {
            mode = Mode::Block;
            current.push('/');
            current.push('*');
            index += 2;
            continue;
        }

        if ch == '\'' {
            mode = Mode::Squote;
            current.push(ch);
            index += 1;
            continue;
        }
        if ch == '"' {
            mode = Mode::Dquote;
            current.push(ch);
            index += 1;
            continue;
        }
        if ch == '`' {
            mode = Mode::Btick;
            current.push(ch);
            index += 1;
            continue;
        }

        if ch == ';' {
            let trimmed = current.trim();
            if !trimmed.is_empty() {
                statements.push(trimmed.to_string());
            }
            current.clear();
            index += 1;
            continue;
        }

        current.push(ch);
        index += 1;
    }

    let trimmed = current.trim();
    if !trimmed.is_empty() {
        statements.push(trimmed.to_string());
    }
    statements
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_on_semicolons_outside_strings_and_comments() {
        let sql = "SELECT 1; SELECT ';' ; -- keep;\nSELECT 2";
        assert_eq!(
            split_sql(sql),
            vec!["SELECT 1", "SELECT ';'", "-- keep;\nSELECT 2"]
        );
    }

    #[test]
    fn keeps_hash_comments_from_splitting() {
        assert_eq!(split_sql("SELECT 1 # ;\n; SELECT 2"), vec!["SELECT 1 # ;", "SELECT 2"]);
    }
}
