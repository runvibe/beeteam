mod support;
use serde_json::{json, Value};
use support::*;
use uuid::Uuid;
async fn board(app: &axum::Router) -> Value {
    let a = ok(
        app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Drawing QA"}),
        None,
    )
    .await;
    let t = ok(
        app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Drawing QA","leaderId":id(&a),"coordinationContext":manual()}),
        None,
    )
    .await;
    ok(
        app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Drawing QA","teamId":id(&t)}),
        None,
    )
    .await
}
fn shape() -> Value {
    json!({"kind":"shape","geometry":{"frame":{"x":0,"y":0,"w":120,"h":120,"z":0},"shape":"rectangle"},"style":{"color":"default","width":2,"fill":"none","opacity":1,"dash":"solid","start":"none","end":"none"}})
}
#[tokio::test]
async fn object_lifecycle_replays_and_retains_deleted_target_links() {
    let app = app().await;
    let b = board(&app).await;
    let path = format!("/api/v2/boards/{}/objects", id(&b));
    let key = Uuid::now_v7();
    let made = request_key(&app, "POST", &path, shape(), None, key).await;
    assert_eq!(made.0, 201, "{made:?}");
    let s = made.1;
    assert_eq!(
        request_key(&app, "POST", &path, shape(), None, key).await.1,
        s
    );
    let mut line = shape();
    line["kind"] = json!("connector");
    line["geometry"] = json!({"start":{"kind":"bound","target":{"kind":"shape","id":id(&s)},"anchor":{"side":"right","offset":0.5},"fallback":{"x":120,"y":60}},"end":{"kind":"free","point":{"x":240,"y":120}},"route":"elbow","z":1});
    let l = ok(&app, "POST", &path, line.clone(), None).await;
    let other = board(&app).await;
    assert_eq!(
        request(
            &app,
            "POST",
            &format!("/api/v2/boards/{}/objects", id(&other)),
            line,
            None
        )
        .await
        .0,
        400
    );
    let item = format!("/api/v2/board-objects/{}", id(&s));
    ok(&app, "DELETE", &item, json!({}), Some(1)).await;
    let page = ok(&app, "GET", &path, json!({}), None).await;
    assert_eq!(page["total"], 1);
    assert_eq!(page["items"][0]["id"], l["id"]);
    let restored = ok(&app, "POST", &format!("{item}/restore"), json!({}), Some(2)).await;
    assert_eq!(restored["id"], s["id"]);
    assert_eq!(ok(&app, "GET", &item, json!({}), None).await["version"], 3);
}
#[tokio::test]
async fn stroke_summary_is_bounded_and_full_get_preserves_samples() {
    let app = app().await;
    let b = board(&app).await;
    let path = format!("/api/v2/boards/{}/objects", id(&b));
    let mut body = shape();
    body["kind"] = json!("stroke");
    body["geometry"].as_object_mut().unwrap().remove("shape");
    body["geometry"]["samples"] = json!(vec![[0.5, 0.5, 0.5]; 8192]);
    body["geometry"]["renderVersion"] = json!(1);
    let s = ok(&app, "POST", &path, body, None).await;
    let page = ok(&app, "GET", &path, json!({}), None).await;
    assert!(
        page["items"][0]["geometry"]["samples"]
            .as_array()
            .unwrap()
            .len()
            <= 128
    );
    assert_eq!(page["items"][0]["previewTruncated"], true);
    let full = ok(
        &app,
        "GET",
        &format!("/api/v2/board-objects/{}", id(&s)),
        json!({}),
        None,
    )
    .await;
    assert_eq!(full["geometry"]["samples"].as_array().unwrap().len(), 8192);
}
