use crate::models::{
    ConnectionRecord, SchemaColumn, SchemaDatabase, SchemaTable, TestConnectionInput,
};
use mysql_async::prelude::*;
use mysql_async::{Conn, Opts, OptsBuilder, SslOpts};
use std::collections::BTreeMap;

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
    Conn::new(opts).await.map_err(format_mysql_error)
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
            columns_by_table.entry(table).or_default().push(SchemaColumn {
                name,
                data_type,
                nullable: nullable.eq_ignore_ascii_case("YES"),
                primary_key: column_key.eq_ignore_ascii_case("PRI"),
            });
        }

        Ok(table_rows
            .into_iter()
            .map(|(name, table_type)| {
                let kind = if table_type.to_uppercase().contains("VIEW") {
                    "VIEW".to_string()
                } else {
                    "TABLE".to_string()
                };
                let columns = columns_by_table.remove(&name).unwrap_or_default();
                SchemaTable {
                    name,
                    kind,
                    columns,
                }
            })
            .collect())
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
        assert!(users.columns.iter().any(|col| col.name == "id" && col.primary_key));
        assert!(app.tables.iter().any(|table| table.name == "active_users" && table.kind == "VIEW"));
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
