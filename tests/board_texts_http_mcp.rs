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
async fn text_http_mcp_share_versions_replay_and_public_snapshots() {
    let app = app().await;
    let a = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Text MCP"}),
        None,
    )
    .await;
    let t = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Text MCP","leaderId":id(&a),"coordinationContext":manual()}),
        None,
    )
    .await;
    let b = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Text MCP","teamId":id(&t)}),
        None,
    )
    .await;
    let input = json!({"content":"literal 😀","style":{"fontSize":20,"fontWeight":400,"align":"left","color":"default"},"frame":{"x":0,"y":0,"w":336,"h":144,"z":0}});
    let key = Uuid::now_v7();
    let made=tool(&app,"create_board_text",json!({"actor":{"kind":"human"},"idempotencyKey":key,"params":{"boardId":id(&b)},"body":input})).await;
    assert!(made["data"]["id"].is_string(), "{made}");
    assert_eq!(
        request_key(
            &app,
            "POST",
            &format!("/api/v2/boards/{}/texts", id(&b)),
            input,
            None,
            key
        )
        .await
        .1,
        made["data"]
    );
    let text = &made["data"];
    let key = Uuid::now_v7();
    let update = json!({"content":"updated"});
    let changed=tool(&app,"update_board_text",json!({"actor":{"kind":"human"},"idempotencyKey":key,"expectedVersion":1,"params":{"textId":id(text)},"body":update})).await;
    assert_eq!(changed["data"]["version"], 2, "{changed}");
    assert_eq!(
        request_key(
            &app,
            "PATCH",
            &format!("/api/v2/board-texts/{}", id(text)),
            update,
            Some(1),
            key
        )
        .await
        .1,
        changed["data"]
    );
}
