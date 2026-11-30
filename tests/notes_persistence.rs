mod support;
use axum::Router;
use serde_json::{json, Value};
use support::*;

async fn fixture(app: &Router) -> (Value, Value) {
    let a = ok(app, "POST", "/api/v2/agents", json!({"name":"Owner"}), None).await;
    let t = ok(
        app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Team","leaderId":id(&a),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Board","teamId":id(&t)}),
        None,
    )
    .await;
    let content = "<script>x</script>\r\n\r\n```rust\r\nlet x = 1;\r\n```\r\n";
    let note = ok(
        app,
        "POST",
        &format!("/api/v2/boards/{}/notes", id(&board)),
        json!({"statusId":id(&board["statuses"][0]),"title":"Notes","content":content}),
        None,
    )
    .await;
    assert_eq!(note["content"], content);
    for field in [
        "executorAgentId",
        "authorAgentId",
        "workScope",
        "autonomyMode",
        "progress",
        "currentSummary",
    ] {
        assert!(note.get(field).is_none());
    }
    (board, note)
}
async fn rejects_deleted_board(app: &Router, board: &Value, note: &Value) {
    let path = format!("/api/v2/notes/{}", id(note));
    assert_eq!(request(app, "GET", &path, json!({}), None).await.0, 404);
    assert_eq!(
        request(app, "PATCH", &path, json!({"title":"late"}), ver(note))
            .await
            .0,
        404
    );
    assert_eq!(
        request(
            app,
            "GET",
            &format!("/api/v2/boards/{}/notes", id(board)),
            json!({}),
            None
        )
        .await
        .0,
        404
    );
}
#[tokio::test]
async fn sqlite_scope_and_tombstones() {
    let (app, pool) = sqlite_app_with_pool().await;
    let key = uuid::Uuid::now_v7();
    let body = json!({"name":"Recover this draft"});
    let (status, original) =
        request_key(&app, "POST", "/api/v2/agents", body.clone(), None, key).await;
    assert_eq!(status, 201);
    sqlx::query(
        "UPDATE request_replays SET expires_at='2001-01-01T00:00:00Z' WHERE request_key=$1",
    )
    .bind(key.to_string())
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(
        request_key(&app, "POST", "/api/v2/agents", body, None, key)
            .await
            .1,
        original
    );

    let (board, note) = fixture(&app).await;
    let (other, _) = fixture(&app).await;
    let outside = uuid::Uuid::parse_str(id(&other["statuses"][0])).unwrap();
    let result = sqlx::query("UPDATE notes SET data=json_set(data,'$.statusId',$1) WHERE id=$2")
        .bind(outside.to_string())
        .bind(id(&note))
        .execute(&pool)
        .await;
    assert!(result.is_err());
    sqlx::query("UPDATE boards SET deleted_at=updated_at WHERE id=$1")
        .bind(id(&board))
        .execute(&pool)
        .await
        .unwrap();
    rejects_deleted_board(&app, &board, &note).await;
}
#[tokio::test]
async fn postgres_scope_and_tombstones() {
    let (app, pool) = app_with_pool().await;
    let key = uuid::Uuid::now_v7();
    let body = json!({"name":"Recover this draft"});
    let (status, original) =
        request_key(&app, "POST", "/api/v2/agents", body.clone(), None, key).await;
    assert_eq!(status, 201);
    sqlx::query(
        "UPDATE request_replays SET expires_at='2001-01-01T00:00:00Z' WHERE request_key=$1",
    )
    .bind(key)
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(
        request_key(&app, "POST", "/api/v2/agents", body, None, key)
            .await
            .1,
        original
    );

    let (board, note) = fixture(&app).await;
    let (other, _) = fixture(&app).await;
    let outside = id(&other["statuses"][0]);
    let result = sqlx::query(
        "UPDATE notes SET data=jsonb_set(data,'{statusId}',to_jsonb($1::text)) WHERE id=$2",
    )
    .bind(outside)
    .bind(uuid::Uuid::parse_str(id(&note)).unwrap())
    .execute(&pool)
    .await;
    assert!(result.is_err());
    sqlx::query("UPDATE boards SET deleted_at=updated_at WHERE id=$1")
        .bind(uuid::Uuid::parse_str(id(&board)).unwrap())
        .execute(&pool)
        .await
        .unwrap();
    rejects_deleted_board(&app, &board, &note).await;
}
