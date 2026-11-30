use crate::{dto::local_drafts::DraftRequest, repositories::contracts::LocalDraftRepository};
use anyhow::{ensure, Result};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::Arc;
use uuid::Uuid;

pub const MAX_DRAFT_BYTES: usize = 8 * 1024 * 1024;
pub fn scope(installation: Uuid, connection_profile: &str) -> String {
    Sha256::digest(format!("{installation}\0{connection_profile}").as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
pub struct LocalDraftService {
    repository: Arc<dyn LocalDraftRepository>,
}
impl LocalDraftService {
    pub fn new(repository: Arc<dyn LocalDraftRepository>) -> Self {
        Self { repository }
    }
    pub fn execute(&self, request: DraftRequest) -> Result<Value> {
        match request {
            DraftRequest::Load { kind, id } => self.repository.load(kind, id),
            DraftRequest::Save { kind, id, value } => {
                ensure!(id.get_version_num() == 7, "invalid_draft_id");
                ensure!(
                    serde_json::to_vec(&value)?.len() <= MAX_DRAFT_BYTES,
                    "draft_too_large"
                );
                self.repository.save(kind, id, &value)?;
                Ok(Value::Null)
            }
            DraftRequest::Remove { kind, id } => {
                self.repository.remove(kind, id)?;
                Ok(Value::Null)
            }
            DraftRequest::List { kind, offset } => {
                Ok(serde_json::to_value(self.repository.list(kind, offset)?)?)
            }
        }
    }
}
