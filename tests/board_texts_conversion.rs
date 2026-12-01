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
#[tokio::test]
async fn cross_board_conversion_receipt_cannot_delete_another_note(){
 let (app,pool)=sqlite_app_with_pool().await;
 let a=ok(&app,"POST","/api/v2/agents",json!({"name":"Receipt"}),None).await;
 let team=ok(&app,"POST","/api/v2/teams",json!({"name":"Receipt","leaderId":id(&a),"coordinationContext":manual()}),None).await;
 let b=ok(&app,"POST","/api/v2/boards",json!({"name":"Source","teamId":id(&team)}),None).await;
 let other=ok(&app,"POST","/api/v2/boards",json!({"name":"Other","teamId":id(&team)}),None).await;
 let text=ok(&app,"POST",&format!("/api/v2/boards/{}/texts",id(&b)),json!({"content":"source","style":{"fontSize":20,"fontWeight":400,"align":"left","color":"default"},"frame":{"x":0,"y":0,"w":336,"h":144,"z":0}}),None).await;
 let converted=ok(&app,"POST",&format!("/api/v2/board-texts/{}/convert-to-note",id(&text)),json!({"title":"Converted","statusId":b["statuses"][0]["id"]}),Some(1)).await;
 let victim=ok(&app,"POST",&format!("/api/v2/boards/{}/notes",id(&other)),json!({"title":"Victim","content":"Keep this","statusId":other["statuses"][0]["id"]}),None).await;
 let note_data:String=sqlx::query_scalar("SELECT data FROM notes WHERE id=$1").bind(id(&victim)).fetch_one(&pool).await.unwrap();
 let raw:String=sqlx::query_scalar("SELECT data FROM board_texts WHERE id=$1").bind(id(&text)).fetch_one(&pool).await.unwrap();let mut data:serde_json::Value=serde_json::from_str(&raw).unwrap();data["_conversion"]["noteId"]=victim["id"].clone();data["_conversion"]["noteVersion"]=victim["version"].clone();data["_conversion"]["noteData"]=serde_json::from_str(&note_data).unwrap();data["convertedNoteId"]=victim["id"].clone();
 sqlx::query("UPDATE board_texts SET data=$1 WHERE id=$2").bind(data.to_string()).bind(id(&text)).execute(&pool).await.unwrap();
 let result=request_key(&app,"POST",&format!("/api/v2/board-texts/{}/conversion/undo",id(&text)),json!({"conversionId":converted["conversionId"],"expectedNoteVersion":victim["version"]}),Some(2),Uuid::now_v7()).await;
 assert_eq!(result.1["code"],"version_conflict");assert!(ok(&app,"GET",&format!("/api/v2/notes/{}",id(&victim)),json!({}),None).await["deletedAt"].is_null());
}
