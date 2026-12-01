mod support;
use serde_json::{json,Value};
use support::*;
use uuid::Uuid;
pub async fn fixture(app:&axum::Router)->Value {
 let a=ok(app,"POST","/api/v2/agents",json!({"name":"Text QA"}),None).await;
 let t=ok(app,"POST","/api/v2/teams",json!({"name":"Text QA","leaderId":id(&a),"coordinationContext":manual()}),None).await;
 ok(app,"POST","/api/v2/boards",json!({"name":"Text QA","teamId":id(&t)}),None).await
}
pub fn body()->Value {json!({"content":"Hello **literal** <script>\nsecond line","style":{"fontSize":20,"fontWeight":400,"align":"left","color":"default"},"frame":{"x":12,"y":-24,"w":336,"h":144,"z":1}})}
#[tokio::test]
async fn text_lifecycle_is_versioned_and_replayable(){
 let app=app().await;let board=fixture(&app).await;
 let path=format!("/api/v2/boards/{}/texts",id(&board));let key=Uuid::now_v7();
 let created=request_key(&app,"POST",&path,body(),None,key).await;
 assert_eq!(created.0,201,"{:?}",created);let text=created.1;
 assert_eq!(request_key(&app,"POST",&path,body(),None,key).await.1,text);
 let item=format!("/api/v2/board-texts/{}",id(&text));
 let updated=ok(&app,"PATCH",&item,json!({"content":"😀".repeat(300)}),Some(1)).await;
 assert_eq!(updated["version"],2);
 let page=ok(&app,"GET",&path,json!({}),None).await;
 assert_eq!(page["items"][0]["preview"].as_str().unwrap().chars().count(),300);
 assert!(page["items"][0].get("content").is_none());
 let deleted=ok(&app,"POST",&format!("{item}/delete"),json!({}),Some(2)).await;
 assert!(!deleted["deletedAt"].is_null());
 assert_eq!(ok(&app,"GET",&path,json!({}),None).await["total"],0);
 let restored=ok(&app,"POST",&format!("{item}/restore"),json!({}),Some(3)).await;
 assert_eq!(restored["id"],text["id"]);assert_eq!(restored["version"],4);
}

#[tokio::test]
async fn pagination_has_unicode_summaries_and_is_board_scoped(){
 let app=app().await;let board=fixture(&app).await;let other=fixture(&app).await;
 let path=format!("/api/v2/boards/{}/texts",id(&board));
 let mut b=body(); b["content"]=json!("😀".repeat(600));
 let created=ok(&app,"POST",&path,b,None).await;
 let page=ok(&app,"GET",&format!("{path}?limit=1&offset=0"),json!({}),None).await;
 assert_eq!(page["items"][0]["preview"].as_str().unwrap().chars().count(),512);
 assert_eq!(page["items"][0]["previewTruncated"],true);
 assert!(page["items"][0].get("_conversion").is_none());
 assert_eq!(ok(&app,"GET",&format!("/api/v2/boards/{}/texts",id(&other)),json!({}),None).await["total"],0);
 let item=format!("/api/v2/board-texts/{}",id(&created));
 assert_eq!(ok(&app,"GET",&item,json!({}),None).await["content"],created["content"]);
 assert_eq!(request_key(&app,"PATCH",&item,json!({"content":"stale"}),Some(99),Uuid::now_v7()).await.1["code"],"version_conflict");
}
