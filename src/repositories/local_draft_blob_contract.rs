use anyhow::Result;
use serde_json::Value;
use uuid::Uuid;
pub trait LocalBlobDraftRepository: Send + Sync {
    fn begin(&self, id: Uuid, size: u64, hash: &str) -> Result<()>;
    fn append(&self, id: Uuid, offset: u64, bytes: &[u8]) -> Result<()>;
    fn commit(&self, id: Uuid) -> Result<()>;
    fn read(&self, id: Uuid, offset: u64) -> Result<Value>;
    fn remove(&self, id: Uuid) -> Result<()>;
}
