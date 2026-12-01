use crate::{
    dto::board_preferences::{Reply, Request},
    repositories::contracts::PreferenceStore,
};
use anyhow::{ensure, Result};
use std::sync::Arc;

pub struct BoardPreferenceService(pub Arc<dyn PreferenceStore>);
impl BoardPreferenceService {
    pub fn execute(&self, request: Request) -> Result<Reply> {
        match request {
            Request::Load { board_id } => self.0.access(board_id, None),
            Request::CompareAndSet {
                board_id,
                revision,
                value,
            } => {
                ensure!(
                    value.valid() && Some(value.revision) == revision.checked_add(1),
                    "invalid_revision"
                );
                self.0.access(board_id, Some((revision, &value)))
            }
        }
    }
}
