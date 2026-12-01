use crate::{
    dto::local_draft_blobs::{BlobDraftRequest, BLOB_BYTES, CHUNK_BYTES},
    repositories::contracts::LocalBlobDraftRepository,
};
use anyhow::{ensure, Result};
use serde_json::Value;
use std::sync::Arc;
pub struct LocalBlobDraftService {
    repository: Arc<dyn LocalBlobDraftRepository>,
}
impl LocalBlobDraftService {
    pub fn new(repository: Arc<dyn LocalBlobDraftRepository>) -> Self {
        Self { repository }
    }
    pub fn execute(&self, request: BlobDraftRequest) -> Result<Value> {
        let id = match &request {
            BlobDraftRequest::Begin { id, .. }
            | BlobDraftRequest::Append { id, .. }
            | BlobDraftRequest::Commit { id }
            | BlobDraftRequest::Read { id, .. }
            | BlobDraftRequest::Remove { id } => id,
        };
        ensure!(id.get_version_num() == 7, "invalid_draft_id");
        match request {
            BlobDraftRequest::Begin { id, size, hash } => {
                ensure!(
                    size > 0
                        && size <= BLOB_BYTES
                        && hash.len() == 64
                        && hash
                            .bytes()
                            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
                    "invalid_blob_metadata"
                );
                self.repository.begin(id, size, &hash)?;
            }
            BlobDraftRequest::Append { id, offset, bytes } => {
                ensure!(
                    bytes.len() <= CHUNK_BYTES && offset <= BLOB_BYTES,
                    "invalid_blob_chunk"
                );
                self.repository.append(id, offset, &bytes)?;
            }
            BlobDraftRequest::Commit { id } => self.repository.commit(id)?,
            BlobDraftRequest::Read { id, offset } => {
                ensure!(offset <= BLOB_BYTES, "invalid_blob_offset");
                return self.repository.read(id, offset);
            }
            BlobDraftRequest::Remove { id } => self.repository.remove(id)?,
        };
        Ok(Value::Null)
    }
}
