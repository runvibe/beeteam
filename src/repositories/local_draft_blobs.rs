use super::contracts::LocalBlobDraftRepository;
use crate::dto::local_draft_blobs::{CHUNK_BYTES, PROFILE_BYTES};
use anyhow::{ensure, Result};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
    sync::Mutex,
};
use uuid::Uuid;
#[derive(Deserialize, Serialize, PartialEq)]
struct Metadata {
    size: u64,
    hash: String,
}
pub struct FileBlobDraftRepository {
    directory: Dir,
    writes: Mutex<()>,
}
impl FileBlobDraftRepository {
    pub fn open(root: &Path, scope: &str) -> Result<Self> {
        ensure!(
            scope.len() == 64 && scope.bytes().all(|b| b.is_ascii_hexdigit()),
            "invalid_draft_scope"
        );
        std::fs::create_dir_all(root)?;
        let root = Dir::open_ambient_dir(root, ambient_authority())?;
        root.create_dir_all(scope)?;
        Ok(Self {
            directory: root.open_dir(scope)?,
            writes: Mutex::new(()),
        })
    }
    fn metadata(&self, id: Uuid) -> Result<Metadata> {
        Ok(serde_json::from_slice(
            &self.directory.read(format!("{id}.json"))?,
        )?)
    }
    fn atomic(&self, target: &str, bytes: &[u8]) -> Result<()> {
        let temp = format!("{}.tmp", Uuid::now_v7());
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        let mut f = self.directory.open_with(&temp, &opts)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        self.directory.rename(&temp, &self.directory, target)?;
        Ok(())
    }
}
impl LocalBlobDraftRepository for FileBlobDraftRepository {
    fn begin(&self, id: Uuid, size: u64, hash: &str) -> Result<()> {
        let _guard = self.writes.lock().unwrap();
        let metadata = Metadata {
            size,
            hash: hash.into(),
        };
        if self.directory.try_exists(format!("{id}.json"))? {
            ensure!(self.metadata(id)? == metadata, "blob_identity_conflict");
            return Ok(());
        }
        let mut total = size;
        for entry in self.directory.entries()? {
            let entry = entry?;
            if entry.file_name().to_string_lossy().ends_with(".json") {
                let m: Metadata = serde_json::from_slice(&self.directory.read(entry.file_name())?)?;
                total = total
                    .checked_add(m.size)
                    .ok_or_else(|| anyhow::anyhow!("blob_quota"))?;
            }
        }
        ensure!(total <= PROFILE_BYTES, "blob_quota");
        self.atomic(&format!("{id}.json"), &serde_json::to_vec(&metadata)?)
    }
    fn append(&self, id: Uuid, offset: u64, bytes: &[u8]) -> Result<()> {
        let _guard = self.writes.lock().unwrap();
        let metadata = self.metadata(id)?;
        ensure!(
            offset.saturating_add(bytes.len() as u64) <= metadata.size,
            "blob_chunk_size"
        );
        let complete = self.directory.try_exists(format!("{id}.bin"))?;
        let path = format!("{id}.{}", if complete { "bin" } else { "part" });
        let mut opts = OpenOptions::new();
        opts.read(true).write(true).create(!complete);
        let mut file = self.directory.open_with(path, &opts)?;
        let size = file.metadata()?.len();
        if offset < size {
            ensure!(offset + bytes.len() as u64 <= size, "blob_chunk_overlap");
            file.seek(SeekFrom::Start(offset))?;
            let mut prior = vec![0; bytes.len()];
            file.read_exact(&mut prior)?;
            ensure!(prior == bytes, "blob_chunk_conflict");
            return Ok(());
        }
        ensure!(!complete && offset == size, "blob_chunk_offset");
        file.seek(SeekFrom::End(0))?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    }
    fn commit(&self, id: Uuid) -> Result<()> {
        let _guard = self.writes.lock().unwrap();
        let m = self.metadata(id)?;
        if self.directory.try_exists(format!("{id}.bin"))? {
            return Ok(());
        }
        let bytes = self.directory.read(format!("{id}.part"))?;
        ensure!(bytes.len() as u64 == m.size, "incomplete_blob");
        let hash = Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        ensure!(hash == m.hash, "blob_hash_mismatch");
        self.directory
            .rename(format!("{id}.part"), &self.directory, format!("{id}.bin"))?;
        Ok(())
    }
    fn read(&self, id: Uuid, offset: u64) -> Result<Value> {
        let _guard = self.writes.lock().unwrap();
        if !self.directory.try_exists(format!("{id}.bin"))? {
            return Ok(Value::Null);
        }
        let m = self.metadata(id)?;
        ensure!(offset <= m.size, "invalid_blob_offset");
        let mut f = self.directory.open(format!("{id}.bin"))?;
        f.seek(SeekFrom::Start(offset))?;
        let mut bytes = vec![0; CHUNK_BYTES.min((m.size - offset) as usize)];
        f.read_exact(&mut bytes)?;
        Ok(json!({"bytes":bytes,"size":m.size,"hash":m.hash}))
    }
    fn remove(&self, id: Uuid) -> Result<()> {
        let _guard = self.writes.lock().unwrap();
        for suffix in ["part", "bin", "json"] {
            let name = format!("{id}.{suffix}");
            if self.directory.try_exists(&name)? {
                self.directory.remove_file(name)?;
            }
        }
        Ok(())
    }
}
