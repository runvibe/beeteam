use beeteam::{dto::local_draft_blobs::BlobDraftRequest,repositories::local_draft_blobs::FileBlobDraftRepository,services::local_draft_blobs::LocalBlobDraftService};
use std::sync::Arc;
use tauri::{ipc::CapabilityBuilder,Manager};
pub struct BlobState{origin:String,service:LocalBlobDraftService}
pub fn install(app:&tauri::App,url:&tauri::Url,scope:&str)->anyhow::Result<()> {
 let origin=url.origin().ascii_serialization();let directory=app.path().app_data_dir()?.join("draft-blobs");
 app.manage(BlobState{origin:origin.clone(),service:LocalBlobDraftService::new(Arc::new(FileBlobDraftRepository::open(&directory,scope)?))});
 app.add_capability(CapabilityBuilder::new("native-local-draft-blobs").local(false).window("main").remote(format!("{origin}/*")).permission("allow-local-draft-blobs"))?;Ok(())
}
#[tauri::command]
pub fn local_draft_blobs(window:tauri::WebviewWindow,state:tauri::State<'_,BlobState>,request:BlobDraftRequest)->Result<serde_json::Value,String> {
 let url=window.url().map_err(|_|"draft_origin_unavailable")?;
 if !super::local_drafts::authorized(window.label(),&url,&state.origin){return Err("draft_origin_denied".into());}
 state.service.execute(request).map_err(|_|"draft_blob_storage_failed".into())
}
