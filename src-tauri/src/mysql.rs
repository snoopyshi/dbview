use crate::models::{
    ConnectionRecord, SchemaColumn, SchemaDatabase, SchemaIndex, SchemaTable, SqlStatementResult,
    TestConnectionInput,
};
use mysql_async::consts::{ColumnFlags, ColumnType};
use mysql_async::prelude::*;
use mysql_async::{Column, Conn, Opts, OptsBuilder, Row, SslOpts, Value};
use std::collections::BTreeMap;
use std::future::Future;
use std::time::{Duration, Instant};

const MAX_RESULT_ROWS: usize = 1000;
const MAX_BINARY_HEX_CHARS: usize = 32;
pub const CONNECT_TIMEOUT_SECS: u64 = 30;

pub fn connect_timeout_error() -> String {
    format!("connection timed out after {CONNECT_TIMEOUT_SECS}s")
}

pub fn is_connect_timeout(message: &str) -> bool {
    message.contains("connection timed out after") && message.ends_with('s')
}

async fn with_connect_timeout_secs<T, Fut>(secs: u64, fut: Fut) -> Result<T, String>
where
    Fut: Future<Output = Result<T, String>>,
{
    match tokio::time::timeout(Duration::from_secs(secs), fut).await {
        Ok(result) => result,
        Err(_) => Err(connect_timeout_error()),
    }
}

async fn with_connect_timeout<T, Fut>(fut: Fut) -> Result<T, String>
where
    Fut: Future<Output = Result<T, String>>,
{
    with_connect_timeout_secs(CONNECT_TIMEOUT_SECS, fut).await
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct IndexStatistic {
    table_name: String,
    index_name: String,
    seq: u32,
    column_name: Option<String>,
    non_unique: bool,
}

fn parse_index_rows(
    rows: Vec<(String, String, String, Option<String>, String)>,
) -> Vec<IndexStatistic> {
    rows.into_iter()
        .map(
            |(table_name, index_name, seq, column_name, non_unique)| IndexStatistic {
                table_name,
                index_name,
                seq: seq.trim().parse().unwrap_or(0),
                column_name,
                non_unique: non_unique.trim() != "0",
            },
        )
        .collect()
}

fn index_column_label(column_name: &Option<String>) -> String {
    match column_name {
        Some(name) if !name.trim().is_empty() => name.clone(),
        _ => "表达式".to_string(),
    }
}

/// Group STATISTICS rows into per-table indexes. Columns follow SEQ_IN_INDEX.
/// PRIMARY is listed before other indexes.
fn group_table_indexes(rows: &[IndexStatistic]) -> BTreeMap<String, Vec<SchemaIndex>> {
    let mut ordered = rows.to_vec();
    ordered.sort_by(|a, b| {
        (&a.table_name, &a.index_name, a.seq).cmp(&(&b.table_name, &b.index_name, b.seq))
    });

    let mut grouped: BTreeMap<String, Vec<SchemaIndex>> = BTreeMap::new();
    for row in ordered {
        let label = index_column_label(&row.column_name);
        let indexes = grouped.entry(row.table_name).or_default();
        if let Some(existing) = indexes
            .iter_mut()
            .find(|index| index.name == row.index_name)
        {
            existing.columns.push(label);
        } else {
            indexes.push(SchemaIndex {
                name: row.index_name,
                columns: vec![label],
                unique: !row.non_unique,
            });
        }
    }

    for indexes in grouped.values_mut() {
        indexes.sort_by(|a, b| {
            let rank = |name: &str| u8::from(!name.eq_ignore_ascii_case("PRIMARY"));
            rank(&a.name)
                .cmp(&rank(&b.name))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
                .then_with(|| a.name.cmp(&b.name))
        });
    }
    grouped
}

//链接会话
pub struct Session {
    conn: Conn,
}

pub fn format_mysql_error(err: mysql_async::Error) -> String {
    match err {
        mysql_async::Error::Server(server) => {
            format!("{}: {}", server.code, server.message)
        }
        other => other.to_string(),
    }
}

fn build_opts(
    host: &str,
    port: u16,
    database: &str,
    username: &str,
    password: &str,
    ssl: bool,
) -> Opts {
    let mut builder = OptsBuilder::default()
        .ip_or_hostname(host.to_string())
        .tcp_port(port)
        .user(Some(username.to_string()))
        .pass(Some(password.to_string()));
    if !database.trim().is_empty() {
        builder = builder.db_name(Some(database.to_string()));
    }
    if ssl {
        builder = builder.ssl_opts(Some(SslOpts::default()));
    }
    builder.into()
}

pub async fn open_conn(
    host: &str,
    port: u16,
    database: &str,
    username: &str,
    password: &str,
    ssl: bool,
) -> Result<Conn, String> {
    let opts = build_opts(host, port, database, username, password, ssl);
    with_connect_timeout(async { Conn::new(opts).await.map_err(format_mysql_error) }).await
}

pub async fn test_connection(input: &TestConnectionInput) -> Result<(), String> {
    let mut conn = open_conn(
        &input.host,
        input.port,
        &input.database,
        &input.username,
        &input.password,
        input.ssl,
    )
    .await?;
    conn.query_drop("SELECT 1")
        .await
        .map_err(format_mysql_error)?;
    conn.disconnect().await.map_err(format_mysql_error)?;
    Ok(())
}

pub async fn kill_query(
    record: &ConnectionRecord,
    password: &str,
    mysql_id: u32,
) -> Result<(), String> {
    let mut conn = open_conn(
        &record.host,
        record.port,
        &record.database,
        &record.username,
        password,
        record.ssl,
    )
    .await?;
    let result = conn
        .query_drop(format!("KILL QUERY {mysql_id}"))
        .await
        .map_err(format_mysql_error);
    let _ = conn.disconnect().await;
    result
}

impl Session {
    pub async fn connect(record: &ConnectionRecord, password: &str) -> Result<Self, String> {
        let conn = open_conn(
            &record.host,
            record.port,
            &record.database,
            &record.username,
            password,
            record.ssl,
        )
        .await?;
        Ok(Self { conn })
    }

    pub async fn disconnect(self) -> Result<(), String> {
        self.conn.disconnect().await.map_err(format_mysql_error)
    }

    pub async fn connection_id(&mut self) -> Result<u32, String> {
        let id: Option<u64> = self
            .conn
            .query_first("SELECT CONNECTION_ID()")
            .await
            .map_err(format_mysql_error)?;
        id.map(|value| value as u32)
            .ok_or_else(|| "无法读取 CONNECTION_ID()".to_string())
    }

    pub async fn ping(&mut self) -> Result<(), String> {
        // 目标库前如果有代理，COM_PING 可能被代理本地应答，后端会话仍会空闲超时。
        self.conn
            .query_drop("SELECT 1")
            .await
            .map_err(format_mysql_error)
    }

    pub async fn list_schema(&mut self) -> Result<Vec<SchemaDatabase>, String> {
        let db_names: Vec<String> = self
            .conn
            .query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME")
            .await
            .map_err(format_mysql_error)?;

        let mut databases = Vec::new();
        for name in db_names {
            let tables = self.list_tables(&name).await?;
            databases.push(SchemaDatabase { name, tables });
        }
        Ok(databases)
    }

    async fn list_tables(&mut self, schema: &str) -> Result<Vec<SchemaTable>, String> {
        let table_rows: Vec<(String, String)> = self
            .conn
            .exec(
                "SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
                (schema,),
            )
            .await
            .map_err(format_mysql_error)?;

        let column_rows: Vec<(String, String, String, String, String)> = self
            .conn
            .exec(
                "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION",
                (schema,),
            )
            .await
            .map_err(format_mysql_error)?;

        let mut columns_by_table: BTreeMap<String, Vec<SchemaColumn>> = BTreeMap::new();
        for (table, name, data_type, nullable, column_key) in column_rows {
            columns_by_table
                .entry(table)
                .or_default()
                .push(SchemaColumn {
                    name,
                    data_type,
                    nullable: nullable.eq_ignore_ascii_case("YES"),
                    primary_key: column_key.eq_ignore_ascii_case("PRI"),
                });
        }

        let mut indexes_by_table = self.list_indexes(schema).await?;

        Ok(table_rows
            .into_iter()
            .map(|(name, table_type)| {
                let kind = if table_type.to_uppercase().contains("VIEW") {
                    "VIEW".to_string()
                } else {
                    "TABLE".to_string()
                };
                let columns = columns_by_table.remove(&name).unwrap_or_default();
                let indexes = indexes_by_table.remove(&name).unwrap_or_default();
                SchemaTable {
                    name,
                    kind,
                    columns,
                    indexes,
                }
            })
            .collect())
    }

    async fn list_indexes(
        &mut self,
        schema: &str,
    ) -> Result<BTreeMap<String, Vec<SchemaIndex>>, String> {
        let rows: Vec<(String, String, String, Option<String>, String)> = self
            .conn
            .exec(
                "SELECT TABLE_NAME, INDEX_NAME, CAST(SEQ_IN_INDEX AS CHAR), COLUMN_NAME, CAST(NON_UNIQUE AS CHAR) \
                 FROM information_schema.STATISTICS \
                 WHERE TABLE_SCHEMA = ? \
                 ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
                (schema,),
            )
            .await
            .map_err(format_mysql_error)?;
        Ok(group_table_indexes(&parse_index_rows(rows)))
    }

    pub async fn execute_sql(&mut self, sql: &str) -> Result<Vec<SqlStatementResult>, String> {
        let sql = sql.trim();
        if sql.is_empty() {
            return Err("SQL 不能为空".into());
        }

        let started = Instant::now();
        let mut result = self
            .conn
            .query_iter(sql)
            .await
            .map_err(format_mysql_error)?;
        let mut outputs = Vec::new();

        loop {
            if result.columns_ref().is_empty() {
                outputs.push(SqlStatementResult::Exec {
                    affected_rows: result.affected_rows(),
                    message: result.info().into_owned(),
                    duration_ms: elapsed_ms(started),
                });
                result.next().await.map_err(format_mysql_error)?;
            } else {
                let columns_meta = result.columns_ref();
                let binary_flags: Vec<bool> = columns_meta.iter().map(is_binary_column).collect();
                let columns: Vec<String> = columns_meta
                    .iter()
                    .map(|column| column.name_str().into_owned())
                    .collect();
                let mut rows = Vec::new();
                let mut truncated = false;
                while let Some(row) = result.next().await.map_err(format_mysql_error)? {
                    if rows.len() >= MAX_RESULT_ROWS {
                        truncated = true;
                        continue;
                    }
                    rows.push(format_row(&row, &binary_flags));
                }
                let row_count = rows.len();
                outputs.push(SqlStatementResult::Rows {
                    columns,
                    rows,
                    truncated,
                    row_count,
                    duration_ms: elapsed_ms(started),
                });
            }

            if result.is_empty() {
                break;
            }
        }

        if outputs.is_empty() {
            outputs.push(SqlStatementResult::Exec {
                affected_rows: result.affected_rows(),
                message: result.info().into_owned(),
                duration_ms: elapsed_ms(started),
            });
        }

        result.drop_result().await.map_err(format_mysql_error)?;
        Ok(outputs)
    }
}

fn elapsed_ms(started: Instant) -> u64 {
    started.elapsed().as_millis() as u64
}

fn is_binary_column(column: &Column) -> bool {
    match column.column_type() {
        ColumnType::MYSQL_TYPE_BIT | ColumnType::MYSQL_TYPE_GEOMETRY => true,
        ColumnType::MYSQL_TYPE_TINY_BLOB
        | ColumnType::MYSQL_TYPE_BLOB
        | ColumnType::MYSQL_TYPE_MEDIUM_BLOB
        | ColumnType::MYSQL_TYPE_LONG_BLOB
        | ColumnType::MYSQL_TYPE_STRING
        | ColumnType::MYSQL_TYPE_VAR_STRING
        | ColumnType::MYSQL_TYPE_VARCHAR => column.flags().contains(ColumnFlags::BINARY_FLAG),
        _ => false,
    }
}

fn format_row(row: &Row, binary_flags: &[bool]) -> Vec<String> {
    (0..row.len())
        .map(|index| {
            let binary = binary_flags.get(index).copied().unwrap_or(false);
            match row.as_ref(index) {
                Some(value) => format_value(value, binary),
                None => "NULL".into(),
            }
        })
        .collect()
}

pub fn format_value(value: &Value, binary: bool) -> String {
    match value {
        Value::NULL => "NULL".into(),
        Value::Bytes(bytes) => format_bytes(bytes, binary),
        Value::Int(value) => value.to_string(),
        Value::UInt(value) => value.to_string(),
        Value::Float(value) => value.to_string(),
        Value::Double(value) => value.to_string(),
        Value::Date(year, month, day, hour, minute, second, micros) => {
            format_date(*year, *month, *day, *hour, *minute, *second, *micros)
        }
        Value::Time(negative, days, hours, minutes, seconds, micros) => {
            format_time(*negative, *days, *hours, *minutes, *seconds, *micros)
        }
    }
}

fn format_bytes(bytes: &[u8], binary: bool) -> String {
    if binary {
        return hex_summary(bytes);
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_string(),
        Err(_) => hex_summary(bytes),
    }
}

fn hex_summary(bytes: &[u8]) -> String {
    let max_bytes = MAX_BINARY_HEX_CHARS / 2;
    let take = bytes.len().min(max_bytes);
    let mut out = String::from("0x");
    for byte in &bytes[..take] {
        out.push_str(&format!("{byte:02x}"));
    }
    if bytes.len() > take {
        out.push('…');
    }
    out
}

fn format_date(
    year: u16,
    month: u8,
    day: u8,
    hour: u8,
    minute: u8,
    second: u8,
    micros: u32,
) -> String {
    if hour == 0 && minute == 0 && second == 0 && micros == 0 {
        return format!("{year:04}-{month:02}-{day:02}");
    }
    let mut out = format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}");
    if micros > 0 {
        out.push_str(&format!(".{micros:06}"));
    }
    out
}

fn format_time(
    negative: bool,
    days: u32,
    hours: u8,
    minutes: u8,
    seconds: u8,
    micros: u32,
) -> String {
    let total_hours = days * 24 + u32::from(hours);
    let sign = if negative { "-" } else { "" };
    let mut out = format!("{sign}{total_hours:02}:{minutes:02}:{seconds:02}");
    if micros > 0 {
        out.push_str(&format!(".{micros:06}"));
    }
    out
}

pub fn is_query_cancelled(message: &str) -> bool {
    message.starts_with("1317:")
}

pub fn is_connection_lost(message: &str) -> bool {
    if is_query_cancelled(message) {
        return false;
    }
    let lower = message.to_lowercase();
    lower.contains("gone away")
        || lower.contains("lost connection")
        || lower.contains("broken pipe")
        || lower.contains("connection reset")
        || message.starts_with("2006:")
        || message.starts_with("2013:")
}

#[cfg(test)]
mod format_tests {
    use super::*;
    use mysql_async::Value;

    #[test]
    fn null_becomes_null_text() {
        assert_eq!(format_value(&Value::NULL, false), "NULL");
    }

    #[test]
    fn utf8_bytes_become_text() {
        assert_eq!(
            format_value(&Value::Bytes(b"a@example.com".to_vec()), false),
            "a@example.com"
        );
    }

    #[test]
    fn binary_bytes_become_hex_summary() {
        assert_eq!(
            format_value(&Value::Bytes(vec![0x00, 0xff, 0x10]), true),
            "0x00ff10"
        );
        let long = vec![0xab; 20];
        let formatted = format_value(&Value::Bytes(long), true);
        assert_eq!(formatted, format!("0x{}…", "ab".repeat(16)));
        assert_eq!(formatted.chars().filter(|ch| *ch != '…').count(), 2 + 32);
    }

    #[test]
    fn numbers_and_dates_become_strings() {
        assert_eq!(format_value(&Value::Int(-3), false), "-3");
        assert_eq!(format_value(&Value::UInt(42), false), "42");
        assert_eq!(
            format_value(&Value::Date(2026, 3, 12, 9, 14, 22, 0), false),
            "2026-03-12 09:14:22"
        );
        assert_eq!(
            format_value(&Value::Time(false, 0, 1, 2, 3, 0), false),
            "01:02:03"
        );
        assert_eq!(
            format_value(&Value::Time(true, 1, 2, 3, 4, 0), false),
            "-26:03:04"
        );
    }

    #[test]
    fn statistics_rows_become_ordered_indexes() {
        let rows = parse_index_rows(vec![
            (
                "orders".into(),
                "idx_user".into(),
                "2".into(),
                Some("created_at".into()),
                "1".into(),
            ),
            (
                "users".into(),
                "idx_email".into(),
                "1".into(),
                Some("email".into()),
                "1".into(),
            ),
            (
                "users".into(),
                "PRIMARY".into(),
                "1".into(),
                Some("id".into()),
                "0".into(),
            ),
            (
                "users".into(),
                "uniq_name".into(),
                "2".into(),
                Some("name".into()),
                "0".into(),
            ),
            (
                "users".into(),
                "uniq_name".into(),
                "1".into(),
                Some("email".into()),
                "0".into(),
            ),
            (
                "users".into(),
                "idx_expr".into(),
                "1".into(),
                None,
                "1".into(),
            ),
            (
                "orders".into(),
                "idx_user".into(),
                "1".into(),
                Some("user_id".into()),
                "1".into(),
            ),
        ]);
        let grouped = group_table_indexes(&rows);
        let users = grouped.get("users").unwrap();
        assert_eq!(
            users,
            &vec![
                SchemaIndex {
                    name: "PRIMARY".into(),
                    columns: vec!["id".into()],
                    unique: true,
                },
                SchemaIndex {
                    name: "idx_email".into(),
                    columns: vec!["email".into()],
                    unique: false,
                },
                SchemaIndex {
                    name: "idx_expr".into(),
                    columns: vec!["表达式".into()],
                    unique: false,
                },
                SchemaIndex {
                    name: "uniq_name".into(),
                    columns: vec!["email".into(), "name".into()],
                    unique: true,
                },
            ]
        );
        let orders = grouped.get("orders").unwrap();
        assert_eq!(
            orders[0].columns,
            vec!["user_id".to_string(), "created_at".to_string()]
        );
    }

    #[test]
    fn mysql_1317_is_cancel_not_connection_loss() {
        let message = "1317: Query execution was interrupted";
        assert!(is_query_cancelled(message), "{message}");
        assert!(!is_connection_lost(message), "{message}");
        assert!(is_connection_lost("2006: MySQL server has gone away"));
        assert!(!is_query_cancelled("2006: MySQL server has gone away"));
    }

    #[test]
    fn connect_timeout_message_is_detectable() {
        let message = connect_timeout_error();
        assert!(is_connect_timeout(&message), "{message}");
        assert!(!is_connect_timeout(
            "Input/output error: Operation timed out"
        ));
    }

    #[tokio::test]
    async fn with_connect_timeout_returns_timeout_error() {
        let result = with_connect_timeout_secs(0, async {
            tokio::time::sleep(Duration::from_millis(50)).await;
            Ok::<(), String>(())
        })
        .await;
        let err = result.expect_err("should time out");
        assert!(is_connect_timeout(&err), "{err}");
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;
    use crate::models::ConnectionRecord;

    #[tokio::test]
    async fn live_connect_and_schema() {
        if std::env::var("DBVIEW_LIVE_MYSQL").ok().as_deref() != Some("1") {
            return;
        }
        let record = ConnectionRecord {
            id: "live".into(),
            name: "live".into(),
            host: "127.0.0.1".into(),
            port: 3307,
            database: "app".into(),
            username: "app".into(),
            ssl: false,
        };
        let mut session = Session::connect(&record, "password")
            .await
            .expect("connect");
        let schema = session.list_schema().await.expect("schema");
        let app = schema.iter().find(|db| db.name == "app").expect("app db");
        let users = app
            .tables
            .iter()
            .find(|table| table.name == "users")
            .expect("users table");
        assert_eq!(users.kind, "TABLE");
        assert!(
            users
                .columns
                .iter()
                .any(|col| col.name == "id" && col.primary_key)
        );
        assert!(
            users
                .indexes
                .iter()
                .any(|index| index.name.eq_ignore_ascii_case("PRIMARY")
                    && index.columns.iter().any(|column| column == "id")),
            "users indexes: {:?}",
            users.indexes
        );
        let active_users = app
            .tables
            .iter()
            .find(|table| table.name == "active_users" && table.kind == "VIEW")
            .expect("active_users view");
        assert!(
            active_users.indexes.is_empty(),
            "{:?}",
            active_users.indexes
        );
        session.disconnect().await.expect("disconnect");
    }

    #[tokio::test]
    async fn live_execute_select_and_syntax_error() {
        if std::env::var("DBVIEW_LIVE_MYSQL").ok().as_deref() != Some("1") {
            return;
        }
        let record = ConnectionRecord {
            id: "live".into(),
            name: "live".into(),
            host: "127.0.0.1".into(),
            port: 3307,
            database: "app".into(),
            username: "app".into(),
            ssl: false,
        };
        let mut session = Session::connect(&record, "password")
            .await
            .expect("connect");
        let rows = session
            .execute_sql("SELECT 1 AS n, NULL AS empty")
            .await
            .expect("select");
        match &rows[0] {
            crate::models::SqlStatementResult::Rows {
                columns,
                rows,
                truncated,
                row_count,
                ..
            } => {
                assert_eq!(columns, &vec!["n".to_string(), "empty".to_string()]);
                assert_eq!(rows, &vec![vec!["1".to_string(), "NULL".to_string()]]);
                assert!(!*truncated);
                assert_eq!(*row_count, 1);
            }
            other => panic!("expected rows, got {other:?}"),
        }
        let err = session
            .execute_sql("SELEC 1")
            .await
            .expect_err("syntax error");
        assert!(
            err.contains("1064") || err.to_lowercase().contains("syntax"),
            "{err}"
        );
        session.disconnect().await.expect("disconnect");
    }

    #[tokio::test]
    async fn live_kill_query_cancels_sleep_and_keeps_session() {
        if std::env::var("DBVIEW_LIVE_MYSQL").ok().as_deref() != Some("1") {
            return;
        }
        let record = ConnectionRecord {
            id: "live".into(),
            name: "live".into(),
            host: "127.0.0.1".into(),
            port: std::env::var("DBVIEW_LIVE_MYSQL_PORT")
                .ok()
                .and_then(|value| value.parse().ok())
                .unwrap_or(3307),
            database: "app".into(),
            username: "app".into(),
            ssl: false,
        };
        let mut session = Session::connect(&record, "password")
            .await
            .expect("connect");
        let mysql_id = session.connection_id().await.expect("connection id");
        let sleep = tokio::spawn(async move {
            let result = session.execute_sql("SELECT SLEEP(8)").await;
            (session, result)
        });
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        kill_query(&record, "password", mysql_id)
            .await
            .expect("kill query");
        let (mut session, result) = sleep.await.expect("join");
        let err = result.expect_err("sleep should be interrupted");
        assert!(is_query_cancelled(&err), "{err}");
        assert!(!is_connection_lost(&err), "{err}");
        let rows = session
            .execute_sql("SELECT 1 AS n")
            .await
            .expect("session stays open");
        match &rows[0] {
            crate::models::SqlStatementResult::Rows { rows, .. } => {
                assert_eq!(rows, &vec![vec!["1".to_string()]]);
            }
            other => panic!("expected rows, got {other:?}"),
        }
        session.disconnect().await.expect("disconnect");
    }

    #[tokio::test]
    async fn live_wrong_password_has_error_text() {
        if std::env::var("DBVIEW_LIVE_MYSQL").ok().as_deref() != Some("1") {
            return;
        }
        let result = Session::connect(
            &ConnectionRecord {
                id: "live".into(),
                name: "live".into(),
                host: "127.0.0.1".into(),
                port: 3307,
                database: "app".into(),
                username: "app".into(),
                ssl: false,
            },
            "wrong",
        )
        .await;
        let err = match result {
            Ok(_) => panic!("wrong password should fail"),
            Err(err) => err,
        };
        assert!(
            err.contains("1045") || err.to_lowercase().contains("access denied"),
            "{err}"
        );
    }
}
