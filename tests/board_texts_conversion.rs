mod support;
use serde_json::json;
use support::*;
use uuid::Uuid;
#[tokio::test]
async fn conversion_replays_and_undo_redo_keep_identity() {
    let app = app().await;
    let agent = ok(&app, "POST", "/api/v2/agents", json!({"name":"Text"}), None).await;
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Text","leaderId":id(&agent),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Text","teamId":id(&team)}),
        None,
    )
    .await;
    let text=ok(&app,"POST",&format!("/api/v2/boards/{}/texts",id(&board)),json!({"content":"# literal <script> **hello**\nsecond line","style":{"fontSize":20,"fontWeight":400,"align":"left","color":"default"},"frame":{"x":12,"y":24,"w":336,"h":144,"z":1}}),None).await;
    let path = format!("/api/v2/board-texts/{}", id(&text));
    let key = Uuid::now_v7();
    let input = json!({"title":"Literal","statusId":board["statuses"][0]["id"]});
    let (code, converted) = request_key(
        &app,
        "POST",
        &format!("{path}/convert-to-note"),
        input.clone(),
        Some(1),
        key,
    )
    .await;
    assert!((200..300).contains(&code), "{code} {converted}");
    assert_eq!(
        request_key(
            &app,
            "POST",
            &format!("{path}/convert-to-note"),
            input,
            Some(1),
            key
        )
        .await
        .1,
        converted
    );
    assert!(converted["text"].get("_conversion").is_none());
    let change = json!({"conversionId":converted["conversionId"],"expectedNoteVersion":converted["note"]["version"]});
    let undone = ok(
        &app,
        "POST",
        &format!("{path}/conversion/undo"),
        change,
        ver(&converted["text"]),
    )
    .await;
    assert!(undone["text"]["convertedAt"].is_null());
    assert!(!undone["note"]["deletedAt"].is_null());
    let redone=ok(&app,"POST",&format!("{path}/conversion/redo"),json!({"conversionId":converted["conversionId"],"expectedNoteVersion":undone["note"]["version"]}),ver(&undone["text"])).await;
    assert_eq!(redone["note"]["id"], converted["note"]["id"]);
    let edited = ok(
        &app,
        "PATCH",
        &format!("/api/v2/notes/{}", id(&redone["note"])),
        json!({"content":"Remote edit"}),
        ver(&redone["note"]),
    )
    .await;
    let failure = request_key(
        &app,
        "POST",
        &format!("{path}/conversion/undo"),
        json!({"conversionId":converted["conversionId"],"expectedNoteVersion":edited["version"]}),
        ver(&redone["text"]),
        Uuid::now_v7(),
    )
    .await;
    assert_eq!(failure.1["code"], "version_conflict");
}
