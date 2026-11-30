#![cfg(feature = "mcp")]
mod support;
use axum::{body::Body, http::Request, Router};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use support::*;
use tower::ServiceExt;
use uuid::Uuid;

async fn tool(app: &Router, name: &str, args: Value) -> Value {
    let response = app.clone().oneshot(Request::post("/mcp")
        .header("host","127.0.0.1").header("content-type","application/json")
        .header("accept","application/json, text/event-stream").header("mcp-protocol-version","2025-11-25")
        .body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}).to_string())).unwrap()).await.unwrap();
    let envelope: Value =
        serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap();
    envelope["result"]["structuredContent"].clone()
}

#[tokio::test]
async fn mcp_and_http_share_idempotency_actor_and_versions() {
    let app = app().await;
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Agent"}),
        None,
    )
    .await;
    let context = json!({"mode":"manual","source":"direct-human","confirmationId":Uuid::now_v7()});
    let team_body = json!({"name":"Direct","leaderId":id(&agent),"coordinationContext":context});
    let rejected = request_key(
        &app,
        "POST",
        "/api/v2/teams",
        team_body.clone(),
        None,
        Uuid::new_v4(),
    )
    .await;
    assert_eq!(rejected.0, 400);
    assert_eq!(rejected.1["code"], "invalid_request");
    let key = Uuid::now_v7();
    let as_agent = tool(
        &app,
        "createTeam",
        json!({"actor":{"kind":"agent","id":id(&agent)},"idempotencyKey":key,"body":team_body}),
    )
    .await;
    assert_eq!(as_agent["code"], "invalid_actor_context");
    let created = tool(
        &app,
        "createTeam",
        json!({"actor":{"kind":"human"},"idempotencyKey":key,"body":team_body}),
    )
    .await;
    let team = &created["data"];
    assert_eq!(
        team["creationContext"]["source"], "direct-human",
        "{created}"
    );
    assert_eq!(
        request_key(&app, "POST", "/api/v2/teams", team_body, None, key)
            .await
            .1,
        *team
    );
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"A","teamId":id(team)}),
        None,
    )
    .await;
    let task_body = json!({"title":"Direct task","authorAgentId":id(&agent),"executorAgentId":id(&agent),
        "workScope":test_project_scope(),"coordinationContext":context});
    let rejected = tool(
        &app,
        "createTask",
        json!({"actor":{"kind":"human"},"idempotencyKey":Uuid::new_v4(),
        "params":{"boardId":id(&board)},"body":task_body}),
    )
    .await;
    assert_eq!(rejected["code"], "invalid_request");
    let mut legacy_task = task_body;
    legacy_task["coordinationContext"] = manual();
    assert_eq!(
        request_key(
            &app,
            "POST",
            &format!("/api/v2/boards/{}/tasks", id(&board)),
            legacy_task,
            None,
            Uuid::new_v4()
        )
        .await
        .0,
        201
    );
    let status = id(&board["statuses"][0]);
    let board_path = format!("/api/v2/boards/{}", id(&board));
    let key = Uuid::now_v7();
    let body = json!({"statusId":status,"title":"A","content":"# Keep\r\n"});
    let arguments = json!({"actor":{"kind":"human"},"idempotencyKey":key,"params":{"boardId":id(&board)},"body":body});
    let created = tool(&app, "create_note", arguments.clone()).await;
    let note = &created["data"];
    assert_eq!(note["content"], body["content"], "{created}");
    assert_eq!(
        request_key(
            &app,
            "POST",
            &format!("{board_path}/notes"),
            body,
            None,
            key
        )
        .await
        .1,
        *note
    );
    let path = format!("/api/v2/notes/{}", id(note));
    let edit = json!({"content":"é".repeat(131072)});
    let key = Uuid::now_v7();
    let params = json!({"noteId":id(note)});
    let updated=tool(&app,"update_note",json!({"params":params,"actor":{"kind":"human"},"expectedVersion":1,"idempotencyKey":key,"body":edit})).await;
    assert_eq!(updated["data"]["version"], 2);
    assert_eq!(
        request_key(&app, "PATCH", &path, edit, Some(1), key)
            .await
            .1,
        updated["data"]
    );
    let invalid = json!({"content":format!("{}a","é".repeat(131072))});
    let error=tool(&app,"update_note",json!({"params":params,"actor":{"kind":"human"},"expectedVersion":2,"idempotencyKey":Uuid::now_v7(),"body":invalid})).await;
    assert_eq!(error["code"], "invalid_request");
    let read = tool(&app, "get_note", json!({"params":params})).await;
    assert_eq!(read["data"], get(&app, &path).await);
    let cards = tool(
        &app,
        "list_board_cards",
        json!({"params":{"boardId":id(&board)},"query":{"statusId":status}}),
    )
    .await;
    assert_eq!(
        cards["data"],
        get(&app, &format!("{board_path}/cards?statusId={status}")).await
    );
    assert_eq!(tool(&app, "create_note", arguments).await, created);
    let author = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Note author"}),
        None,
    )
    .await;
    let actor_key = Uuid::now_v7();
    let mut authored = json!({"actor":{"kind":"agent","id":id(&author)},"idempotencyKey":actor_key,
        "params":{"boardId":id(&board)},"body":{"statusId":status,"title":"Receipt","content":"Original"}});
    let receipt = tool(&app, "create_note", authored.clone()).await;
    assert_eq!(receipt["data"]["createdBy"]["actorId"], author["id"]);
    ok(
        &app,
        "PUT",
        &format!("/api/v2/agents/{}/archive", id(&author)),
        json!({"archived":true}),
        ver(&author),
    )
    .await;
    assert_eq!(tool(&app, "create_note", authored.clone()).await, receipt);
    authored["body"]["title"] = json!("collision");
    assert_eq!(
        tool(&app, "create_note", authored.clone()).await["code"],
        "idempotency_conflict"
    );
    authored["idempotencyKey"] = json!(Uuid::now_v7());
    assert_eq!(
        tool(&app, "create_note", authored).await["code"],
        "archived_resource"
    );
    let missing = tool(
        &app,
        "list_board_cards",
        json!({"params":{"boardId":id(&board)}}),
    )
    .await;
    assert_eq!(missing["code"], "invalid_request");
}

#[tokio::test]
async fn maximal_json_escaped_markdown_respects_the_configured_transport_cap() {
    let (state, mut config) = app_state().await;
    config.body_limit_bytes = beeteam::config::DEFAULT_BODY_LIMIT_BYTES;
    let app = beeteam::routes::create_router(state.clone(), &config);
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Owner"}),
        None,
    )
    .await;
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Team","leaderId":id(&agent),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Board","teamId":id(&team)}),
        None,
    )
    .await;
    let path = format!("/api/v2/boards/{}/notes", id(&board));
    let text = "\u{1}".repeat(262144);
    let body = json!({"title":"Long","content":text,"statusId":id(&board["statuses"][0])});
    assert!(body.to_string().len() > 1024 * 1024);
    let (status, result) = request(&app, "POST", &path, body.clone(), None).await;
    assert_eq!(status, 201, "{}", result["error"]);
    assert_eq!(
        result["content"].as_str().unwrap().as_bytes(),
        text.as_bytes()
    );
    config.body_limit_bytes = 1024 * 1024;
    let restricted = beeteam::routes::create_router(state, &config);
    assert_eq!(request(&restricted, "POST", &path, body, None).await.0, 413);
    let (status, error) = request(
        &app,
        "PATCH",
        &format!("/api/v2/notes/{}", id(&result)),
        json!({"content":"a\0b"}),
        ver(&result),
    )
    .await;
    assert_eq!(status, 400);
    assert_eq!(error["code"], "invalid_request");
}
