use beeteam::{
    dto::local_drafts::DraftRequest, repositories::local_drafts::FileDraftRepository,
    services::local_drafts::LocalDraftService,
};
use std::sync::Arc;
use tauri::{ipc::CapabilityBuilder, Manager};

pub struct DraftState {
    origin: String,
    service: LocalDraftService,
}
pub fn install(app: &tauri::App, url: &tauri::Url, scope: &str) -> anyhow::Result<()> {
    let origin = url.origin().ascii_serialization();
    let directory = app.path().app_data_dir()?.join("drafts");
    app.manage(DraftState {
        origin: origin.clone(),
        service: LocalDraftService::new(Arc::new(FileDraftRepository::open(&directory, scope)?)),
    });
    app.add_capability(
        CapabilityBuilder::new("native-local-drafts")
            .local(false)
            .window("main")
            .remote(format!("{origin}/*"))
            .permission("allow-local-drafts"),
    )?;
    Ok(())
}
pub(crate) fn authorized(label: &str, current: &tauri::Url, origin: &str) -> bool {
    label == "main"
        && current.scheme() == "http"
        && current.host_str() == Some("127.0.0.1")
        && current.origin().ascii_serialization() == origin
        && (current.path() == "/app" || current.path().starts_with("/app/"))
}
#[tauri::command]
pub fn local_drafts(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, DraftState>,
    request: DraftRequest,
) -> Result<serde_json::Value, String> {
    let url = window.url().map_err(|_| "draft_origin_unavailable")?;
    if !authorized(window.label(), &url, &state.origin) {
        return Err("draft_origin_denied".into());
    }
    state
        .service
        .execute(request)
        .map_err(|_| "draft_storage_failed".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_current_main_app_origin_is_authorized() {
        let origin = "http://127.0.0.1:1234";
        assert!(authorized(
            "main",
            &format!("{origin}/app/notes/one").parse().unwrap(),
            origin
        ));
        for (label, url) in [
            ("other", "http://127.0.0.1:1234/app/"),
            ("main", "http://127.0.0.1:1235/app/"),
            ("main", "https://example.com/app/"),
            ("main", "http://127.0.0.1:1234/api/v1"),
        ] {
            assert!(!authorized(label, &url.parse().unwrap(), origin));
        }
    }
}
