//! Parameterized PostgreSQL selection, filtering, ordering and pagination.
use super::{reads, records::Records};
use crate::dto::backend::{Command, Failure, Result};
use serde_json::Value;
use sqlx::{Postgres, QueryBuilder, Row, Transaction};

use super::records::Selection;

fn table(c: &Command) -> Result<&'static str> {
    Ok(match c.operation.as_str() {
        "listTaskExecutions" => "task_executions",
        "listTaskExecutionIntervals" | "listOpenExecutionIntervals" => "task_execution_intervals",
        "listTaskExecutionTrackingEvents" => "task_execution_tracking_events",
        "listTaskExecutionIntervalRevisions" => "task_execution_interval_revisions",
        "listAgents" | "listAvailableSessionAgents" => "agents",
        "listTeams" => "teams",
        "listBoards" => "boards",
        "listBoardTexts" => "board_texts",
        "listBoardObjects" => "board_objects",
        "listStatuses" => "statuses",
        "listTasks" | "listAllTasks" | "listAgentActivities" => "tasks",
        "listPlans" | "listPlanRevisions" => "plan_revisions",
        "listComments" => "comments",
        "listAttachments" => "attachments",
        "listExecutionSummarys" => "execution_summaries",
        "getTimeline" | "getTimelinePoints" => "events",
        "listChatReferences" => "chat_references",
        "listAgentSessionBindings" => "agent_session_bindings",
        "listTaskSessionDeliveries" | "listSessionDeliveryWork" => "session_deliveries",
        "listTeamMembers" => "agents",
        _ => return Err(Failure::missing()),
    })
}

// Derived fields are read-model projections. Domain execution/approval rules stay in services.
fn projection(table: &str, c: &Command) -> String {
    let base = "r.data || jsonb_build_object('id',r.id,'version',r.version,'createdAt',r.created_at,'updatedAt',r.updated_at,'archivedAt',r.archived_at,'deletedAt',r.deleted_at)";
    match c.operation.as_str() {
        "listBoardObjects" => format!("({base} - 'geometry' - '_previewGeometry') || jsonb_build_object('geometry',r.data->'_previewGeometry','previewTruncated',coalesce(jsonb_array_length(r.data->'geometry'->'samples')>128,false))"),
        "listBoardTexts" => format!("(r.data - 'content' - '_conversion') || jsonb_build_object('id',r.id,'version',r.version,'createdAt',r.created_at,'updatedAt',r.updated_at,'archivedAt',r.archived_at,'deletedAt',r.deleted_at,'preview',left(r.data->>'content',512),'previewTruncated',char_length(r.data->>'content')>512)"),
        "getTimelinePoints" => "jsonb_build_object('id',r.id,'taskId',r.task_id,'type',r.data->'type','occurredAt',r.data->'occurredAt','sequence',r.data->'sequence','actorId',r.data->'actorId')".into(),
        "listTeamMembers" => "jsonb_build_object('agentId',r.id,'name',r.data->'name','role',member.role,'agentArchivedAt',r.archived_at)".into(),
        "listAgentActivities" => format!("{base} || jsonb_build_object('_archived',{},'taskId',r.id,'isCurrentExecutor',r.executor_agent_id=actor.id,'lastWorkedAt',own.created_at,'latestOwnSummaryId',own.id,'taskUpdatedAt',r.updated_at,'_worked',own.id IS NOT NULL,'_authored',r.author_agent_id=actor.id)", archived()),
        _ if table=="tasks" => format!("{base} || jsonb_build_object('_archived',{})",archived()),
        _ if table=="agents" => format!("{base} || jsonb_build_object('bindings',jsonb_build_object('leaderTeamId',(SELECT id FROM teams WHERE leader_id=r.id AND deleted_at IS NULL),'workerTeamId',(SELECT team_id FROM memberships WHERE agent_id=r.id AND deleted_at IS NULL)))"),
        _ if table=="teams" => format!("{base} || jsonb_build_object('workerCount',(SELECT count(*) FROM memberships WHERE team_id=r.id AND deleted_at IS NULL))"),
        _ => base.into(),
    }
}
pub(crate) fn archived() -> &'static str {
    "EXISTS(WITH RECURSIVE a AS (SELECT id,parent_id,board_id,archived_at FROM tasks WHERE id=r.id UNION SELECT t.id,t.parent_id,t.board_id,t.archived_at FROM tasks t JOIN a ON t.id=a.parent_id WHERE t.deleted_at IS NULL) SELECT 1 FROM a JOIN boards b ON b.id=a.board_id WHERE a.archived_at IS NOT NULL OR b.archived_at IS NOT NULL)"
}

fn base(c: &Command, table: &'static str) -> Result<QueryBuilder<Postgres>> {
    let mut q = QueryBuilder::new("WITH source AS (SELECT ");
    q.push(projection(table, c))
        .push(" AS value FROM ")
        .push(table)
        .push(" r ");
    if c.operation == "listTeamMembers" {
        q.push("JOIN (SELECT leader_id AS id,'leader' AS role FROM teams WHERE id=").push_bind(c.id("teamId")?)
            .push(" UNION ALL SELECT agent_id,'worker' FROM memberships WHERE deleted_at IS NULL AND team_id=").push_bind(c.id("teamId")?)
            .push(") member ON member.id=r.id ");
    }
    if c.operation == "listAgentActivities" {
        q.push("CROSS JOIN (SELECT ").push_bind(c.id("agentId")?).push("::uuid AS id) actor LEFT JOIN LATERAL (SELECT id,created_at FROM execution_summaries WHERE task_id=r.id AND deleted_at IS NULL AND data->>'actorId'=actor.id::text ORDER BY created_at DESC,id DESC LIMIT 1) own ON true ");
    }
    q.push("WHERE ");
    q.push(if matches!(table,"board_texts"|"board_objects") || (table == "attachments" && c.q("includeRemoved") == true) {
        "true"
    } else {
        "r.deleted_at IS NULL"
    });
    if table == "board_objects" {
        match c.q("state").as_str().unwrap_or("active") {"deleted"=>{q.push(" AND r.deleted_at IS NOT NULL");},"all"=>{},_=>{q.push(" AND r.deleted_at IS NULL");}}
    }
    if table == "board_texts" {
        let converted="r.data->>'convertedAt' IS NOT NULL";
        match c.q("state").as_str().unwrap_or("active") {
            "deleted" => { q.push(" AND r.deleted_at IS NOT NULL"); },
            "converted" => {q.push(" AND r.deleted_at IS NULL AND ").push(converted);},
            "all" => {},
            _ => {q.push(" AND r.deleted_at IS NULL AND r.data->>'convertedAt' IS NULL");},
        }
    }
    if c.operation == "listOpenExecutionIntervals" {
        q.push(" AND r.state='open'");
    }
    if c.operation != "listAgentActivities" && c.operation != "listTeamMembers" {
        for key in ["boardId", "taskId", "agentId", "planId", "intervalId"] {
            if let Some(id) = c.params.get(key) {
                if key == "taskId" && table == "events" && c.q("includeChildren") == true {
                    q.push(" AND r.task_id IN (WITH RECURSIVE tree AS (SELECT id FROM tasks WHERE id=").push_bind(c.id(key)?)
                        .push(" UNION SELECT t.id FROM tasks t JOIN tree ON t.parent_id=tree.id WHERE t.deleted_at IS NULL) SELECT id FROM tree)");
                } else {
                    q.push(" AND r.data->>")
                        .push_bind(key.to_string())
                        .push("=")
                        .push_bind(id.clone());
                }
            }
        }
    }
    if c.operation == "listPlans" {
        q.push(" AND NOT EXISTS(SELECT 1 FROM plan_revisions newer WHERE newer.plan_id=r.plan_id AND newer.deleted_at IS NULL AND (newer.data->>'revision')::bigint > (r.data->>'revision')::bigint)");
    }
    if table == "teams" {
        if let Some(id) = c.query.get("workerId") {
            q.push(" AND EXISTS(SELECT 1 FROM memberships WHERE team_id=r.id AND deleted_at IS NULL AND data->'agentId'=").push_bind(id.clone()).push(")");
        }
    }
    q.push("), filtered AS (SELECT value FROM source WHERE true");
    filters(&mut q, c);
    q.push(") ");
    Ok(q)
}

fn field(q: &mut QueryBuilder<Postgres>, key: &str, text: bool) {
    q.push(if text { "value->>" } else { "value->" })
        .push_bind(key.to_owned());
}
fn filters(q: &mut QueryBuilder<Postgres>, c: &Command) {
    if matches!(c.operation.as_str(), "listBoardTexts" | "listBoardObjects") { return; }
    if c.operation == "listSessionDeliveryWork" {
        q.push(" AND value->>'state' IN (SELECT jsonb_array_elements_text(").push_bind(c.q("states")).push("::jsonb)) AND (value->'destination'->>'installationId'=").push_bind(c.q("installationId").as_str().unwrap_or("").to_owned())
            .push(" OR (value->>'bindingId' IS NULL AND EXISTS(SELECT 1 FROM agent_session_bindings b WHERE b.agent_id=(value->>'targetAgentId')::uuid AND b.deleted_at IS NULL AND b.data->>'endedAt' IS NULL AND b.data->>'installationId'=").push_bind(c.q("installationId").as_str().unwrap_or("").to_owned()).push(")))");
        return;
    }
    if c.operation == "listAvailableSessionAgents" {
        q.push(" AND value->>'archivedAt' IS NULL AND NOT EXISTS(SELECT 1 FROM agent_session_bindings b WHERE b.agent_id=(value->>'id')::uuid AND b.deleted_at IS NULL AND b.data->>'endedAt' IS NULL)");
    }
    if c.operation == "listAgentActivities" {
        q.push(" AND (");
        q.push(match c.q("relation").as_str().unwrap_or("any") {
            "authored" => "(value->>'_authored')::boolean", "executing" => "(value->>'isCurrentExecutor')::boolean",
            "worked" => "(value->>'_worked')::boolean", _=>"((value->>'_authored')::boolean OR (value->>'isCurrentExecutor')::boolean OR (value->>'_worked')::boolean)",
        }).push(")");
    }
    if c.operation == "listAgents"
        && (c.query.contains_key("teamId") || c.query.contains_key("role"))
    {
        let role = c.q("role");
        let fields: &[&str] = match role.as_str() {
            Some("leader") => &["leaderTeamId"],
            Some("worker") => &["workerTeamId"],
            _ => &["leaderTeamId", "workerTeamId"],
        };
        q.push(" AND (");
        for (i, f) in fields.iter().enumerate() {
            if i > 0 {
                q.push(" OR ");
            }
            q.push("value->'bindings'->").push_bind(f.to_string());
            if let Some(team) = c.query.get("teamId") {
                q.push("=").push_bind(team.clone());
            } else {
                q.push(" <> 'null'::jsonb");
            }
        }
        q.push(")");
    }
    for (key, expected) in &c.query {
        if matches!(
            key.as_str(),
            "offset"
                | "limit"
                | "sortBy"
                | "sortOrder"
                | "includeChildren"
                | "includeRemoved"
                | "limitPerColumn"
                | "relation"
                | "workerId"
        ) || (c.operation == "listAgents" && matches!(key.as_str(), "role" | "teamId"))
        {
            continue;
        }
        if key == "includeArchived" {
            if *expected == false {
                q.push(" AND value->>'archivedAt' IS NULL");
            }
            continue;
        }
        if key == "rootOnly" {
            if *expected == true {
                q.push(" AND value->>'parentId' IS NULL");
            }
            continue;
        }
        q.push(" AND ");
        match key.as_str() {
            "archived" => {
                q.push(
                    "COALESCE((value->>'_archived')::boolean, value->>'archivedAt' IS NOT NULL)=",
                )
                .push_bind(expected.as_bool().unwrap_or(false));
            }
            "system" => {
                q.push("(value->>'systemKey' IS NOT NULL)=")
                    .push_bind(expected.as_bool().unwrap_or(false));
            }
            "blocked" => {
                q.push("value->'block'->'blocked'=")
                    .push_bind(expected.clone());
            }
            "types" => {
                q.push_bind(expected.clone())
                    .push(" @> jsonb_build_array(value->'type')");
            }
            "text" if c.operation == "listComments" => {
                // Literal substring: %, _ and backslash never become SQL wildcards.
                q.push("strpos(COALESCE(");
                field(q, "body", true);
                q.push(",''),")
                    .push_bind(expected.as_str().unwrap_or("").to_owned())
                    .push(")>0");
            }
            "name" | "title" | "label" | "fileName" => {
                q.push("strpos(lower(COALESCE(");
                field(
                    q,
                    if key == "fileName" {
                        "originalName"
                    } else {
                        key
                    },
                    true,
                );
                q.push(",'')), lower(")
                    .push_bind(expected.as_str().unwrap_or("").to_owned())
                    .push("))>0");
            }
            "mediaType" => {
                q.push("(");
                for (index, mime) in expected.as_str().unwrap_or("").split(',').enumerate() {
                    if index > 0 {
                        q.push(" OR ");
                    }
                    q.push("lower(");
                    field(q, key, true);
                    q.push(")=lower(")
                        .push_bind(mime.trim().to_owned())
                        .push(")");
                }
                q.push(")");
            }
            _ if key.ends_with("From") || key.ends_with("Before") => {
                let prefix = key.trim_end_matches("From").trim_end_matches("Before");
                let name = if prefix == "updated" && c.operation == "listAgentActivities" {
                    "taskUpdatedAt".into()
                } else {
                    format!("{prefix}At")
                };
                q.push("(");
                field(q, &name, true);
                q.push(")::timestamptz")
                    .push(if key.ends_with("From") { ">=" } else { "<" })
                    .push_bind(expected.as_str().unwrap_or("").to_owned())
                    .push("::timestamptz");
            }
            _ => {
                q.push("COALESCE(");
                field(q, key, false);
                q.push(",'null'::jsonb)=").push_bind(expected.clone());
            }
        }
    }
}

pub(super) async fn select(tx: &mut Transaction<'_, Postgres>, c: &Command) -> Result<Selection> {
    if c.operation == "getAgentLatestActivity" {
        return super::agent_activity::postgres(tx, c).await;
    }
    if c.operation == "getTaskExecutionIntervalUsage" {
        return crate::repositories::tracking::postgres::select(tx, c).await;
    }
    if matches!(
        c.operation.as_str(),
        "getTaskUsage" | "listTaskUsageDimensions"
    ) {
        return super::usage::postgres::select(tx, c).await;
    }
    if c.operation == "listTaskParticipants" {
        return super::participants::postgres(tx, c).await;
    }
    if c.operation == "getTaskOverview" {
        return super::overview::postgres::select(tx, c).await;
    }
    let table = table(c)?;
    let mut count = base(c, table)?;
    count.push("SELECT count(*) FROM filtered");
    let total: i64 = count.build_query_scalar().fetch_one(&mut **tx).await?;
    let offset = c.q("offset").as_u64().unwrap_or(0) as usize;
    let limit = c.q("limit").as_u64().unwrap_or(50) as usize;
    let mut q = base(c, table)?;
    q.push("SELECT value FROM filtered ORDER BY ");
    let sort = c.q("sortBy");
    let sort = sort.as_str().unwrap_or(if matches!(c.operation.as_str(), "listBoardTexts" | "listBoardObjects") { "id" } else { "createdAt" });
    let descending = c.q("sortOrder") == "desc";
    if matches!(
        sort,
        "position" | "revision" | "sequence" | "progress" | "version" | "workerCount" | "sizeBytes"
    ) {
        q.push("(");
        field(&mut q, sort, true);
        q.push(")::numeric");
    } else {
        q.push("COALESCE(");
        field(&mut q, sort, true);
        q.push(",'') COLLATE \"C\"");
    }
    q.push(if descending { " DESC" } else { " ASC" }).push(", ");
    field(
        &mut q,
        if c.operation == "listTeamMembers" {
            "agentId"
        } else {
            "id"
        },
        true,
    );
    q.push(if descending { " DESC" } else { " ASC" })
        .push(" LIMIT ")
        .push_bind(limit as i64)
        .push(" OFFSET ")
        .push_bind(offset as i64);
    let rows = q.build().fetch_all(&mut **tx).await?;
    let mut items = Vec::new();
    let mut records = Records::default();
    for row in rows {
        items.push(row.get::<Value, _>("value"));
    }
    if !matches!(
        c.operation.as_str(),
        "listTeamMembers" | "getTimelinePoints" | "listBoardTexts" | "listBoardObjects"
    ) {
        let ids = items
            .iter()
            .map(|value| crate::dto::backend::value_id(&value["id"]))
            .collect::<Result<Vec<_>>>()?;
        if !ids.is_empty() {
            let rows = sqlx::query(sqlx::AssertSqlSafe(format!(
                "SELECT * FROM {table} WHERE id=ANY($1)"
            )))
            .bind(ids)
            .fetch_all(&mut **tx)
            .await?;
            for row in rows {
                records.insert(reads::record(table, &row));
            }
            for item in &mut items {
                let id = crate::dto::backend::value_id(&item["id"])?;
                let record = records
                    .rows
                    .get(&(table, id))
                    .ok_or_else(Failure::missing)?;
                let metadata = record.value();
                for key in ["createdAt", "updatedAt", "archivedAt", "deletedAt"] {
                    item[key] = metadata[key].clone();
                }
                if c.operation == "listAgentActivities" {
                    item["taskUpdatedAt"] = metadata["updatedAt"].clone();
                }
            }
        }
    }
    reads::hydrate(tx, &mut records).await?;
    Ok(Selection {
        items,
        total: total as usize,
        offset,
        limit,
        records,
        table,
    })
}
