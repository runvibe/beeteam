use beeteam::{
    dto::board_preferences::{Reply, Request},
    repositories::board_preferences::FilePreferenceStore,
    services::board_preferences::BoardPreferenceService,
};
use std::sync::Arc;
use tauri::{ipc::CapabilityBuilder, Manager};
pub struct PreferenceState {
    origin: String,
    service: BoardPreferenceService,
}
pub fn install(app: &tauri::App, url: &tauri::Url, scope: &str) -> anyhow::Result<()> {
    let origin = url.origin().ascii_serialization();
    let root = app.path().app_data_dir()?.join("board-layouts");
    app.manage(PreferenceState {
        origin: origin.clone(),
        service: BoardPreferenceService(Arc::new(FilePreferenceStore::open(&root, scope)?)),
    });
    app.add_capability(
        CapabilityBuilder::new("native-board-preferences")
            .local(false)
            .window("main")
            .remote(format!("{origin}/*"))
            .permission("allow-board-preferences"),
    )?;
    Ok(())
}
#[tauri::command]
pub fn board_preferences(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, PreferenceState>,
    request: Request,
) -> Result<Reply, String> {
    let url = window.url().map_err(|_| "layout_origin_unavailable")?;
    if !crate::local_drafts::authorized(window.label(), &url, &state.origin) {
        return Err("layout_origin_denied".into());
    }
    state
        .service
        .execute(request)
        .map_err(|_| "layout_storage_failed".into())
}
