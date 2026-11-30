mod managed_fixture;
mod support;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use managed_fixture::*;
use serde_json::{json, Value};
use support::*;
use tower::ServiceExt;

#[tokio::test]
async fn archived_media_remains_readable_but_deleted_children_and_sse_are_hidden() {
    let (app, agent, _, _) = configured().await;
    let sent = request(
        &app,
        "POST",
        &format!("/api/v2/agents/{}/requests", id(&agent)),
        json!({"content":"create-file"}),
        None,
    )
    .await;
    let snapshot = wait_state(&app, &sent.1, "completed").await;
    let message = &snapshot["messages"]["items"][1];
    let cid = sent.1["conversationId"].as_str().unwrap();
    let path = format!("/api/v2/agent-conversations/{cid}");
    let drawing = request(
        &app,
        "POST",
        &format!("/api/v2/agents/{}/requests", id(&agent)),
        json!({"content":"draw","conversationId":cid}),
        None,
    )
    .await;
    let drawn = wait_state(&app, &drawing.1, "completed").await;
    let image_message = drawn["messages"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["images"].as_array().is_some_and(|v| !v.is_empty()))
        .unwrap();
    let image_path = format!(
        "{path}/messages/{}/images/{}",
        id(image_message),
        id(&image_message["images"][0])
    );
    let row = get(&app, &path).await;
    let archived = request(
        &app,
        "POST",
        &format!("{path}/archive"),
        Value::Null,
        ver(&row),
    )
    .await;
    assert_eq!(archived.0, 200);
    let file = format!(
        "{path}/messages/{}/files/{}",
        id(message),
        id(&message["files"][0])
    );
    async fn raw(app: &axum::Router, path: &str) -> axum::response::Response {
        app.clone()
            .oneshot(
                Request::builder()
                    .uri(path)
                    .header("host", "127.0.0.1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
    }
    assert_eq!(raw(&app, &file).await.status(), 200);
    assert_eq!(raw(&app, &image_path).await.status(), 200);
    let events = format!("/api/v2/agent-requests/{}/events", id(&sent.1));
    let mut stream = raw(&app, &events).await.into_body();
    // Consume the historical batch before checking closure on the next poll.
    let _ = stream.frame().await;
    assert_eq!(
        request(&app, "DELETE", &path, Value::Null, ver(&archived.1))
            .await
            .0,
        200
    );
    for url in [file.clone(), format!("{file}/preview"), events, image_path] {
        assert_eq!(raw(&app, &url).await.status(), 404, "{url}");
    }
    for version in [None, Some(999)] {
        assert_eq!(
            request(
                &app,
                "POST",
                &format!("{path}/messages/{}/recover-files", id(message)),
                Value::Null,
                version
            )
            .await
            .0,
            404
        );
    }
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        while stream.frame().await.is_some() {}
    })
    .await
    .expect("deleted SSE must close");
}

#[tokio::test]
async fn provider_disabled_mcp_lifecycle_still_requires_direct_local_transport() {
    let app = support::app().await;
    for (peer, origin, forwarded, allowed) in [
        ("127.0.0.1:5", None, false, true),
        ("192.0.2.1:5", None, false, false),
        ("127.0.0.1:5", Some("https://evil.example"), false, false),
        ("127.0.0.1:5", None, true, false),
    ] {
        let mut request = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header("host", "127.0.0.1")
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .header("mcp-protocol-version", "2025-11-25")
            .extension(axum::extract::ConnectInfo(
                peer.parse::<std::net::SocketAddr>().unwrap(),
            ));
        if let Some(origin) = origin {
            request = request.header("origin", origin);
        }
        if forwarded {
            request = request.header("x-forwarded-for", "127.0.0.1");
        }
        let response=app.clone().oneshot(request.body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"listArchivedManagedConversations","arguments":{}}}).to_string())).unwrap()).await.unwrap();
        let body: Value =
            serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(
            body["result"]["isError"], !allowed,
            "{peer} {origin:?} {forwarded}: {body}"
        );
        if !allowed {
            assert_eq!(
                body["result"]["structuredContent"]["code"],
                "local_action_forbidden"
            );
        }
    }
}
