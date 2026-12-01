//! Both dialects apply column filters, count each group and paginate their union in one snapshot.
use super::records::{CardSelection, Records};
use crate::dto::backend::{parse_id, Command, Result};
use sqlx::{Postgres, Row, Sqlite, Transaction};

#[derive(Clone, Copy)]
enum Driver {
    Sqlite,
    Postgres,
}

fn selection_sql(driver: Driver) -> String {
    let (parameters, title_match, updated, blocked, task_rank, rank_valid) = match driver {
        Driver::Sqlite => (
            "$1,$2,$3,$4,$5,$6,$7,$8,$9",
            "r.data->>'title' REGEXP s.title",
            "r.updated_at COLLATE beeteam_timestamp >= s.updated",
            "r.data->'block'->>'blocked'",
            "CAST(r.data->>'position' AS INTEGER)",
            "json_type(r.data,'$.boardPosition')='text' AND length(r.data->>'boardPosition')=20 AND r.data->>'boardPosition' NOT GLOB '*[^0-9]*'",
        ),
        Driver::Postgres => (
            "$1::text::uuid,$2::text::uuid,$3::text,$4::text::timestamptz,$5::bool,$6::text::uuid,$7::bool,$8::bool,$9::bool",
            "strpos(lower(r.data->>'title'),lower(s.title)) > 0",
            "r.updated_at >= s.updated",
            "(r.data->'block'->>'blocked')::bool",
            "(r.data->>'position')::numeric",
            "jsonb_typeof(r.data->'boardPosition')='string' AND r.data->>'boardPosition' ~ '^[0-9]{20}$'",
        ),
    };
    let common = format!(
        "r.board_id=s.board AND r.deleted_at IS NULL
        AND (s.status IS NULL OR r.status_id=s.status)
        AND (s.title IS NULL OR {title_match})
        AND (s.updated IS NULL OR {updated})"
    );
    let archived = super::query::archived();
    format!("WITH scope(board,status,title,updated,blocked,executor,archived,notes,tasks) AS (VALUES ({parameters})),
        cards AS (
            SELECT 0 AS category, r.id, CASE WHEN {rank_valid} THEN r.data->>'boardPosition' END AS board_rank, r.data->>'position' AS note_rank, NULL AS task_rank
            FROM notes r CROSS JOIN scope s WHERE s.notes AND {common} AND (r.archived_at IS NOT NULL)=s.archived
            UNION ALL
            SELECT 1 AS category, r.id, CASE WHEN {rank_valid} THEN r.data->>'boardPosition' END AS board_rank, NULL AS note_rank, {task_rank} AS task_rank
            FROM tasks r CROSS JOIN scope s WHERE s.tasks AND {common} AND ({archived})=s.archived
                AND (s.blocked IS NULL OR {blocked}=s.blocked)
                AND (s.executor IS NULL OR r.executor_agent_id=s.executor)
        ), totals AS (
            SELECT count(*) FILTER (WHERE category=0) AS notes, count(*) FILTER (WHERE category=1) AS tasks FROM cards
        ), page AS (
            SELECT * FROM cards ORDER BY (board_rank IS NULL),board_rank,category,note_rank,task_rank,id LIMIT $10 OFFSET $11
        )
        SELECT notes,tasks,CAST(category AS BIGINT) AS category,CAST(page.id AS TEXT) AS id
        FROM totals LEFT JOIN page ON true ORDER BY (board_rank IS NULL),board_rank,category,note_rank,task_rank,page.id")
}

// The binder and result columns are identical for both drivers. UUID and timestamp
// values stay bound; PostgreSQL casts the parameters to their native indexed types.
macro_rules! select_page {
    ($driver:expr, $tx:expr, $c:expr) => {{
        let c = $c;
        let kind = c.q("kind");
        let task_filters =
            c.query.contains_key("executorAgentId") || c.query.contains_key("blocked");
        let notes = kind != "task" && !task_filters;
        let tasks = c.operation == "listBoardCards" && kind != "note";
        let text = |key: &str| c.query.get(key).and_then(|v| v.as_str()).map(str::to_owned);
        let title = text("title").map(|title| match $driver {
            Driver::Sqlite => format!("(?i){}", regex::escape(&title)),
            Driver::Postgres => title,
        });
        let limit = c.q("limit").as_i64().unwrap_or(20);
        let offset = c.q("offset").as_i64().unwrap_or(0);
        let rows = sqlx::query(sqlx::AssertSqlSafe(selection_sql($driver)))
            .bind(c.id("boardId")?.to_string())
            .bind(text("statusId"))
            .bind(title)
            .bind(text("updatedFrom"))
            .bind(c.q("blocked").as_bool())
            .bind(text("executorAgentId"))
            .bind(c.q("archived").as_bool().unwrap_or(false))
            .bind(notes)
            .bind(tasks)
            .bind(limit)
            .bind(offset)
            .fetch_all(&mut **$tx)
            .await?;
        let mut selected = CardSelection {
            entries: vec![],
            records: Records::default(),
            limit: limit as usize,
            offset: offset as usize,
            note_total: rows[0].get::<i64, _>("notes") as usize,
            task_total: rows[0].get::<i64, _>("tasks") as usize,
        };
        let mut note_ids = Vec::new();
        let mut task_ids = Vec::new();
        for row in rows {
            if let Some(id) = row.get::<Option<String>, _>("id") {
                let id = parse_id(&id)?;
                if row.get::<i64, _>("category") == 0 {
                    note_ids.push(id);
                    selected.entries.push(("notes", id));
                } else {
                    task_ids.push(id);
                    selected.entries.push(("tasks", id));
                }
            }
        }
        (selected, note_ids, task_ids)
    }};
}
pub(super) async fn sqlite(tx: &mut Transaction<'_, Sqlite>, c: &Command) -> Result<CardSelection> {
    use super::sqlite::reads;
    let (mut selection, notes, tasks) = select_page!(Driver::Sqlite, tx, c);
    if !notes.is_empty() {
        let rows = sqlx::query("SELECT id,json_remove(data,'$.content') AS data,version,created_at,updated_at,archived_at,deleted_at FROM notes WHERE id IN (SELECT value FROM json_each($1))")
            .bind(serde_json::json!(notes).to_string()).fetch_all(&mut **tx).await?;
        for row in rows {
            selection.records.insert(reads::record("notes", &row));
        }
    }
    reads::load_ids(tx, &mut selection.records, "tasks", &tasks).await?;
    reads::hydrate(tx, &mut selection.records).await?;
    Ok(selection)
}
pub(super) async fn postgres(
    tx: &mut Transaction<'_, Postgres>,
    c: &Command,
) -> Result<CardSelection> {
    use super::reads;
    let (mut selection, notes, tasks) = select_page!(Driver::Postgres, tx, c);
    if !notes.is_empty() {
        let rows = sqlx::query("SELECT id,data - 'content' AS data,version,created_at,updated_at,archived_at,deleted_at FROM notes WHERE id=ANY($1)")
            .bind(&notes).fetch_all(&mut **tx).await?;
        for row in rows {
            selection.records.insert(reads::record("notes", &row));
        }
    }
    reads::load_ids(tx, &mut selection.records, "tasks", &tasks).await?;
    reads::hydrate(tx, &mut selection.records).await?;
    Ok(selection)
}
