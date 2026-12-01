use serde::Deserialize;
use uuid::Uuid;
pub const CHUNK_BYTES: usize = 256 * 1024;
pub const BLOB_BYTES: u64 = 10 * 1024 * 1024;
pub const PROFILE_BYTES: u64 = 100 * 1024 * 1024;
#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "lowercase", deny_unknown_fields)]
pub enum BlobDraftRequest {
    Begin {
        id: Uuid,
        size: u64,
        hash: String,
    },
    Append {
        id: Uuid,
        offset: u64,
        bytes: Vec<u8>,
    },
    Commit {
        id: Uuid,
    },
    Read {
        id: Uuid,
        offset: u64,
    },
    Remove {
        id: Uuid,
    },
}
