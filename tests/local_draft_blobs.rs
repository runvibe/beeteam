use beeteam::{
    dto::local_draft_blobs::BlobDraftRequest,
    repositories::local_draft_blobs::FileBlobDraftRepository,
    services::local_draft_blobs::LocalBlobDraftService,
};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use uuid::Uuid;
#[test]
fn chunks_are_scoped_atomic_and_hash_verified() {
    let dir = tempfile::tempdir().unwrap();
    let repo = FileBlobDraftRepository::open(dir.path(), &"a".repeat(64)).unwrap();
    let service = LocalBlobDraftService::new(Arc::new(repo));
    let id = Uuid::now_v7();
    let bytes = b"recover me".to_vec();
    let hash = Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    service
        .execute(BlobDraftRequest::Begin {
            id,
            size: bytes.len() as u64,
            hash: hash.clone(),
        })
        .unwrap();
    assert!(service
        .execute(BlobDraftRequest::Read { id, offset: 0 })
        .unwrap()
        .is_null());
    service
        .execute(BlobDraftRequest::Append {
            id,
            offset: 0,
            bytes: bytes.clone(),
        })
        .unwrap();
    service
        .execute(BlobDraftRequest::Append {
            id,
            offset: 0,
            bytes: bytes.clone(),
        })
        .unwrap();
    service.execute(BlobDraftRequest::Commit { id }).unwrap();
    let loaded = service
        .execute(BlobDraftRequest::Read { id, offset: 0 })
        .unwrap();
    assert_eq!(loaded["bytes"], serde_json::json!(bytes));
    assert_eq!(loaded["hash"], hash);
    let other = LocalBlobDraftService::new(Arc::new(
        FileBlobDraftRepository::open(dir.path(), &"b".repeat(64)).unwrap(),
    ));
    assert!(other
        .execute(BlobDraftRequest::Read { id, offset: 0 })
        .unwrap()
        .is_null());
    assert!(FileBlobDraftRepository::open(dir.path(), "../escape").is_err());
}
