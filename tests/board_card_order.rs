#![cfg(feature = "mcp")]
mod support;
use axum::{body::Body, http::Request, Router};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use support::*;
use tower::ServiceExt;
use uuid::Uuid;

async fn fixture() -> (Router, Value, Value) {
    let app = app().await;
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Mixed owner"}),
        None,
    )
    .await;
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Mixed","leaderId":id(&agent),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Mixed","teamId":id(&team)}),
        None,
    )
    .await;
    (app, agent, board)
}
async fn task(
    app: &Router,
    agent: &Value,
    board: &Value,
    title: &str,
    parent: Option<&Value>,
) -> Value {
    let mut body = json!({"title":title,"authorAgentId":id(agent),"executorAgentId":id(agent),"workScope":test_project_scope(),"coordinationContext":manual()});
    if let Some(parent) = parent {
        body["parentId"] = parent["id"].clone();
    }
    ok(
        app,
        "POST",
        &format!("/api/v2/boards/{}/tasks", id(board)),
        body,
        parent.and_then(ver),
    )
    .await
}
async fn note(app: &Router, board: &Value, status: &str, title: &str) -> Value {
    ok(
        app,
        "POST",
        &format!("/api/v2/boards/{}/notes", id(board)),
        json!({"title":title,"content":"Preserved **Markdown**","statusId":status}),
        None,
    )
    .await
}
async fn cards(app: &Router, board: &Value, status: &str) -> Vec<String> {
    let mut ids = Vec::new();
    for offset in (0..20).step_by(2) {
        let page = get(
            app,
            &format!(
                "/api/v2/boards/{}/cards?statusId={status}&limit=2&offset={offset}",
                id(board)
            ),
        )
        .await;
        assert!(!page.to_string().contains("boardPosition"));
        for card in page["items"].as_array().unwrap() {
            ids.push(id(&card[card["kind"].as_str().unwrap()]).into());
        }
        if page["hasMore"] == false {
            break;
        }
    }
    ids
}
async fn movement(
    app: &Router,
    kind: &str,
    row: &Value,
    status: &str,
    before: Option<&Value>,
) -> Value {
    let path = format!("/api/v2/{kind}s/{}", id(row));
    let current = get(app, &path).await;
    let mut body = json!({"statusId":status,"beforeCardId":before.map(|v|id(v))});
    if kind == "task" {
        body["manual"] = json!(true);
    }
    ok(
        app,
        if kind == "task" { "PUT" } else { "POST" },
        &format!(
            "{path}/{}",
            if kind == "task" { "position" } else { "move" }
        ),
        body,
        ver(&current),
    )
    .await
}
async fn tool(app: &Router, name: &str, args: Value) -> Value {
    let response=app.clone().oneshot(Request::post("/mcp").header("host","127.0.0.1").header("content-type","application/json").header("accept","application/json, text/event-stream").header("mcp-protocol-version","2025-11-25").body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}).to_string())).unwrap()).await.unwrap();
    let value: Value =
        serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap();
    value["result"].clone()
}
#[tokio::test]
async fn cards_interleave_before_between_after_across_columns_and_parent_groups() {
    let (app, agent, board) = fixture().await;
    let first = id(&board["statuses"][0]);
    let next = id(&board["statuses"][1]);
    let a = task(&app, &agent, &board, "A", None).await;
    let n = note(&app, &board, first, "N").await;
    let b = task(&app, &agent, &board, "B", None).await;
    let m = note(&app, &board, first, "M").await;
    assert_eq!(
        cards(&app, &board, first).await,
        vec![id(&a), id(&n), id(&b), id(&m)]
    );
    movement(&app, "task", &b, first, Some(&n)).await;
    assert_eq!(
        cards(&app, &board, first).await,
        vec![id(&a), id(&b), id(&n), id(&m)]
    );
    movement(&app, "note", &m, first, Some(&b)).await;
    assert_eq!(
        cards(&app, &board, first).await,
        vec![id(&a), id(&m), id(&b), id(&n)]
    );
    movement(&app, "task", &a, first, None).await;
    assert_eq!(
        cards(&app, &board, first).await,
        vec![id(&m), id(&b), id(&n), id(&a)]
    );
    let parent = get(&app, &format!("/api/v2/tasks/{}", id(&a))).await;
    let child = task(&app, &agent, &board, "Child", Some(&parent)).await;
    movement(&app, "task", &child, first, Some(&b)).await;
    assert_eq!(
        cards(&app, &board, first).await,
        vec![id(&m), id(&child), id(&b), id(&n), id(&a)]
    );
    let dest = note(&app, &board, next, "Destination").await;
    let moved = movement(&app, "task", &child, next, Some(&dest)).await;
    let moved_note = movement(&app, "note", &m, next, Some(&child)).await;
    assert_eq!(
        cards(&app, &board, next).await,
        vec![id(&m), id(&child), id(&dest)]
    );
    assert_eq!(moved["parentId"], a["id"]);
    assert_eq!(moved["currentSummary"], child["currentSummary"]);
    assert_eq!(moved["progress"], child["progress"]);
    assert_eq!(moved_note["content"], m["content"]);
    assert_eq!(
        get(
            &app,
            &format!("/api/v2/tasks/{}/execution-summaries", id(&child))
        )
        .await["total"],
        0
    );
    let filtered = get(
        &app,
        &format!(
            "/api/v2/boards/{}/cards?statusId={next}&kind=note",
            id(&board)
        ),
    )
    .await;
    assert_eq!(filtered["items"][0]["note"]["id"], m["id"]);
    assert_eq!(filtered["noteTotal"], 2);
    assert_eq!(filtered["taskTotal"], 0);
}
#[tokio::test]
async fn generic_moves_replay_between_http_mcp_and_reject_hidden_or_ambiguous_anchors() {
    let (app, agent, board) = fixture().await;
    let first = id(&board["statuses"][0]);
    let a = task(&app, &agent, &board, "A", None).await;
    let n = note(&app, &board, first, "N").await;
    let key = Uuid::now_v7();
    let body = json!({"manual":true,"statusId":first,"beforeCardId":id(&n)});
    let path = format!("/api/v2/tasks/{}/position", id(&a));
    let (status, moved) = request_key(&app, "PUT", &path, body.clone(), ver(&a), key).await;
    assert_eq!(status, 200, "{moved}");
    let replay=tool(&app,"moveTask",json!({"actor":{"kind":"human"},"params":{"taskId":id(&a)},"body":body,"expectedVersion":a["version"],"idempotencyKey":key})).await;
    assert_eq!(replay["structuredContent"]["data"], moved, "{replay}");
    let order = cards(&app, &board, first).await;
    for invalid in [
        json!({"manual":true,"statusId":first}),
        json!({"manual":true,"statusId":first,"beforeCardId":null,"beforeTaskId":null}),
        json!({"statusId":first,"beforeCardId":id(&n)}),
        json!({"manual":true,"statusId":first,"beforeCardId":id(&a)}),
    ] {
        assert_eq!(
            request(&app, "PUT", &path, invalid, ver(&moved)).await.0,
            400
        );
    }
    assert_eq!(cards(&app, &board, first).await, order);
    let parent = task(&app, &agent, &board, "Parent", None).await;
    let child = task(&app, &agent, &board, "Child", Some(&parent)).await;
    let parent = get(&app, &format!("/api/v2/tasks/{}", id(&parent))).await;
    ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/archive", id(&parent)),
        json!({"archived":true}),
        ver(&parent),
    )
    .await;
    assert_eq!(
        request(
            &app,
            "POST",
            &format!("/api/v2/notes/{}/move", id(&n)),
            json!({"statusId":first,"beforeCardId":id(&child)}),
            ver(&n)
        )
        .await
        .0,
        400
    );
    let key = Uuid::now_v7();
    let body = json!({"statusId":first,"beforeCardId":id(&a)});
    let moved=tool(&app,"move_note",json!({"actor":{"kind":"human"},"params":{"noteId":id(&n)},"body":body,"expectedVersion":n["version"],"idempotencyKey":key})).await;
    assert_eq!(moved["isError"], false, "{moved}");
    let replay = request_key(
        &app,
        "POST",
        &format!("/api/v2/notes/{}/move", id(&n)),
        body,
        ver(&n),
        key,
    )
    .await;
    assert_eq!(replay.1, moved["structuredContent"]["data"]);
}
#[tokio::test]
async fn restoration_and_execution_status_changes_append_without_regrouping_cards() {
    let (app, agent, board) = fixture().await;
    let first = id(&board["statuses"][0]);
    let next = id(&board["statuses"][1]);
    let a = task(&app, &agent, &board, "A", None).await;
    let n = note(&app, &board, next, "N").await;
    let b = task(&app, &agent, &board, "B", None).await;
    movement(&app, "task", &b, next, None).await;
    let execution = json!({"commitReport":{"hasCommits":false,"commits":[]},"usageReport":session_usage(id(&agent)),"summary":"Work","currentSummary":"Worker-authored work","outcome":"progress","statusId":next,"deliverables":[],"pending":[],"executionContext":{"rootTaskId":id(&a),"originBoardId":id(&board)}});
    let recorded = ok(
        &app,
        "POST",
        &format!("/api/v2/tasks/{}/execution-summaries", id(&a)),
        execution,
        ver(&a),
    )
    .await;
    assert_eq!(
        cards(&app, &board, next).await,
        vec![id(&n), id(&b), id(&a)]
    );
    let archived = ok(
        &app,
        "POST",
        &format!("/api/v2/notes/{}/archive", id(&n)),
        json!({"archived":true}),
        ver(&n),
    )
    .await;
    let restored = ok(
        &app,
        "POST",
        &format!("/api/v2/notes/{}/archive", id(&n)),
        json!({"archived":false}),
        ver(&archived),
    )
    .await;
    assert_eq!(
        cards(&app, &board, next).await,
        vec![id(&b), id(&a), id(&n)]
    );
    movement(&app, "note", &restored, first, None).await;
    let archived = ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/archive", id(&a)),
        json!({"archived":true}),
        ver(&recorded["task"]),
    )
    .await;
    ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/archive", id(&a)),
        json!({"archived":false}),
        ver(&archived),
    )
    .await;
    assert_eq!(cards(&app, &board, next).await, vec![id(&b), id(&a)]);
}
