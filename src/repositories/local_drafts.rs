use super::contracts::LocalDraftRepository;
use crate::dto::local_drafts::{DraftKind, DraftSummary, DraftSummaryPage};
use anyhow::{ensure, Result};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use serde_json::Value;
use std::{
    io::{Read, Write},
    path::Path,
    sync::Mutex,
};
use uuid::Uuid;

/// Capability-relative filesystem operations keep client data out of path resolution.
pub struct FileDraftRepository {
    directory: Dir,
    writes: Mutex<()>,
}
impl FileDraftRepository {
    pub fn open(root: &Path, scope: &str) -> Result<Self> {
        ensure!(
            scope.len() == 64 && scope.bytes().all(|c| c.is_ascii_hexdigit()),
            "invalid_draft_scope"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            std::fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(root)?;
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(root, std::fs::Permissions::from_mode(0o700))?;
        }
        #[cfg(not(unix))]
        std::fs::create_dir_all(root)?;
        let root = Dir::open_ambient_dir(root, ambient_authority())?;
        root.create_dir_all(scope)?;
        #[cfg(unix)]
        {
            use cap_std::fs::PermissionsExt;
            root.set_permissions(scope, cap_std::fs::Permissions::from_mode(0o700))?;
        }
        Ok(Self {
            directory: root.open_dir(scope)?,
            writes: Mutex::new(()),
        })
    }
    fn name(kind: DraftKind, id: Uuid) -> String {
        format!("{}-{id}.json", kind.as_str())
    }
    fn atomic_write(&self, target: &str, bytes: &[u8]) -> Result<()> {
        let temporary = format!("{}.tmp", Uuid::now_v7());
        let result = (|| {
            let mut options = OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use cap_std::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = self.directory.open_with(&temporary, &options)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            self.directory.rename(&temporary, &self.directory, target)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = self.directory.remove_file(temporary);
        }
        result
    }
    fn metadata_name(kind: DraftKind, id: Uuid) -> String {
        format!("{}-{id}.meta", kind.as_str())
    }
    fn read_summary(&self, kind: DraftKind, id: Uuid) -> Result<DraftSummary> {
        let file = self.directory.open(Self::metadata_name(kind, id))?;
        let mut bytes = Vec::new();
        file.take(65537).read_to_end(&mut bytes)?;
        ensure!(bytes.len() <= 65536, "draft_metadata_too_large");
        let summary: DraftSummary = serde_json::from_slice(&bytes)?;
        ensure!(summary.id == id, "draft_metadata_identity_mismatch");
        Ok(summary)
    }
}
impl LocalDraftRepository for FileDraftRepository {
    fn load(&self, kind: DraftKind, id: Uuid) -> Result<Value> {
        let mut file = match self.directory.open(Self::name(kind, id)) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Null),
            Err(e) => return Err(e.into()),
        };
        let limit = 8 * 1024 * 1024;
        ensure!(file.metadata()?.len() <= limit, "draft_too_large");
        let mut bytes = Vec::new();
        (&mut file).take(limit + 1).read_to_end(&mut bytes)?;
        ensure!(bytes.len() <= limit as usize, "draft_too_large");
        Ok(serde_json::from_slice(&bytes)?)
    }
    fn save(&self, kind: DraftKind, id: Uuid, value: &Value) -> Result<()> {
        let _guard = self
            .writes
            .lock()
            .map_err(|_| anyhow::anyhow!("draft_store_poisoned"))?;
        self.atomic_write(&Self::name(kind, id), &serde_json::to_vec(value)?)?;
        // Metadata is only a recovery hint. A stale hint cannot mutate a draft; opening always reads the body.
        self.atomic_write(
            &Self::metadata_name(kind, id),
            &serde_json::to_vec(&summary(id, value, false))?,
        )
    }

    fn remove(&self, kind: DraftKind, id: Uuid) -> Result<()> {
        let _guard = self
            .writes
            .lock()
            .map_err(|_| anyhow::anyhow!("draft_store_poisoned"))?;
        match self.directory.remove_file(Self::name(kind, id)) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        match self.directory.remove_file(Self::metadata_name(kind, id)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
    fn list(&self, kind: DraftKind, offset: usize) -> Result<DraftSummaryPage> {
        let prefix = format!("{}-", kind.as_str());
        let mut ids = Vec::new();
        for entry in self.directory.entries()? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(id) = name
                .to_str()
                .and_then(|n| n.strip_prefix(&prefix))
                .and_then(|n| n.strip_suffix(".json"))
                .and_then(|n| Uuid::parse_str(n).ok())
            else {
                continue;
            };
            ids.push(id);
        }
        ids.sort_by(|a, b| b.cmp(a));
        let next_offset =
            (offset.saturating_add(100) < ids.len()).then_some(offset.saturating_add(100));
        let items = ids
            .into_iter()
            .skip(offset)
            .take(100)
            .map(|id| {
                self.read_summary(kind, id)
                    .unwrap_or_else(|_| summary(id, &Value::Null, true))
            })
            .collect();
        Ok(DraftSummaryPage { items, next_offset })
    }
}
fn summary(id: Uuid, value: &Value, corrupt: bool) -> DraftSummary {
    let manual = value["format"] == "manual-creation" && value["value"]["fields"].is_object();
    let task_move = value["format"] == "task-move"
        && value["taskId"].as_str() == Some(id.to_string().as_str())
        && value["boardId"].is_string()
        && value["pending"].is_object();
    let board_text = value["format"] == "board-text"
        && value["buffer"].is_object()
        && value["boardId"].is_string();
    let board_object=value["format"]=="board-object"&&value["buffer"].is_object()&&value["boardId"].is_string();
    let note = !board_object && !board_text && value["buffer"].is_object() && value["boardId"].is_string();
    let data = if manual { &value["value"] } else { value };
    let short = |value: &Value| {
        value
            .as_str()
            .map(|s| s.chars().take(256).collect::<String>())
    };
    let title = if manual {
        short(&data["fields"]["title"]).or_else(|| short(&data["fields"]["name"]))
    } else if board_object {
        short(&data["buffer"]["kind"])
    } else if board_text {
        short(&data["buffer"]["content"])
    } else if task_move {
        short(&data["title"])
    } else {
        short(&data["buffer"]["title"])
    };
    DraftSummary {
        id,
        workflow: if manual {
            "manual-creation"
        } else if task_move {
            "task-move"
        } else if board_object {
            "board-object"
        } else if board_text {
            "board-text"
        } else if note {
            "note"
        } else {
            "unknown"
        }
        .into(),
        title: title.unwrap_or_default(),
        board_id: short(if manual {
            &data["fields"]["boardId"]
        } else {
            &data["boardId"]
        }),
        note_id: short(&data["noteId"]),
        origin: data["origin"]
            .as_str()
            .map(|s| s.chars().take(4096).collect()),
        dirty: if board_text || board_object {
            data["dirty"] == true
        } else if manual {
            data["dirty"] == true && data["closed"] != true
        } else {
            (note || board_text) && data["operationOnly"] != true
        },
        pending: if manual {
            data["envelope"].is_object() && data["phase"] != "completed" && data["closed"] != true
        } else {
            data["pending"].is_object()
        },
        completed: (data["receipt"].is_object() || data["phase"] == "completed")
            && data["closed"] != true,
        operation_only: task_move || data["operationOnly"] == true,
        corrupt: corrupt || !(manual || note || task_move || board_text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        dto::local_drafts::DraftRequest,
        services::local_drafts::{scope, LocalDraftService},
    };
    use std::sync::Arc;
    #[test]
    fn task_move_metadata_survives_restart_without_exposing_request() {
        let root = tempfile::tempdir().unwrap();
        let namespace = scope(Uuid::now_v7(), "task-move-test");
        let id = Uuid::now_v7();
        let value = serde_json::json!({
            "format":"task-move", "taskId":id, "boardId":Uuid::now_v7(),
            "title":"Move this task", "pending":{
                "payload":{"manual":true,"statusId":Uuid::now_v7(),"beforeTaskId":null},
                "key":"private-request-key", "expectedVersion":3
            }
        });
        FileDraftRepository::open(root.path(), &namespace)
            .unwrap()
            .save(DraftKind::Task, id, &value)
            .unwrap();
        let repository = FileDraftRepository::open(root.path(), &namespace).unwrap();
        let page = repository.list(DraftKind::Task, 0).unwrap();
        let item = &page.items[0];
        assert_eq!(item.workflow, "task-move");
        assert_eq!(item.title, "Move this task");
        assert!(item.pending && item.operation_only);
        assert!(!item.dirty && !item.corrupt && !item.completed);
        assert!(!serde_json::to_string(&page)
            .unwrap()
            .contains("private-request-key"));
        assert_eq!(repository.load(DraftKind::Task, id).unwrap(), value);
    }
    #[test]
    fn drafts_survive_restart_replace_atomically_and_isolate_profiles() {
        let root = tempfile::tempdir().unwrap();
        let installation = Uuid::now_v7();
        let namespace = scope(installation, "sqlite:one");
        let id = Uuid::now_v7();
        {
            let repository = FileDraftRepository::open(root.path(), &namespace).unwrap();
            repository
                .save(DraftKind::Note, id, &serde_json::json!({"content":"old"}))
                .unwrap();
            repository
                .save(
                    DraftKind::Note,
                    id,
                    &serde_json::json!({"content":"new","pending":"stable-key"}),
                )
                .unwrap();
        }
        let repository = FileDraftRepository::open(root.path(), &namespace).unwrap();
        assert_eq!(
            repository.load(DraftKind::Note, id).unwrap()["content"],
            "new"
        );
        assert_eq!(repository.list(DraftKind::Note, 0).unwrap().items.len(), 1);
        assert!(repository.load(DraftKind::Task, id).unwrap().is_null());
        let other =
            FileDraftRepository::open(root.path(), &scope(installation, "sqlite:two")).unwrap();
        assert!(other.load(DraftKind::Note, id).unwrap().is_null());
        std::fs::write(
            root.path().join(&namespace).join("interrupted.tmp"),
            "partial",
        )
        .unwrap();
        assert_eq!(repository.list(DraftKind::Note, 0).unwrap().items.len(), 1);
        repository.remove(DraftKind::Note, id).unwrap();
        assert!(repository.load(DraftKind::Note, id).unwrap().is_null());
    }
    #[test]
    fn listing_is_paged_metadata_and_corruption_does_not_hide_other_drafts() {
        let root = tempfile::tempdir().unwrap();
        let namespace = scope(Uuid::now_v7(), "test");
        let repository = FileDraftRepository::open(root.path(), &namespace).unwrap();
        for _ in 0..101 {
            repository.save(DraftKind::Note, Uuid::now_v7(), &serde_json::json!({"boardId":"board","buffer":{"title":"Short","content":"secret content"},"pending":{"payload":"secret envelope"}})).unwrap();
        }
        let broken = Uuid::now_v7();
        std::fs::write(
            root.path()
                .join(&namespace)
                .join(FileDraftRepository::name(DraftKind::Note, broken)),
            "{",
        )
        .unwrap();
        let first = repository.list(DraftKind::Note, 0).unwrap();
        assert_eq!(first.items.len(), 100);
        assert_eq!(first.next_offset, Some(100));
        assert!(first
            .items
            .iter()
            .any(|item| item.id == broken && item.corrupt));
        let json = serde_json::to_string(&first).unwrap();
        assert!(!json.contains("secret"));
        let last = repository.list(DraftKind::Note, 100).unwrap();
        assert_eq!(last.items.len(), 2);
        assert_eq!(last.next_offset, None);
    }
    #[test]
    fn discovery_never_opens_full_bodies() {
        let root = tempfile::tempdir().unwrap();
        let namespace = scope(Uuid::now_v7(), "test");
        let repository = FileDraftRepository::open(root.path(), &namespace).unwrap();
        let id = Uuid::now_v7();
        repository.save(DraftKind::Note,id,&serde_json::json!({"boardId":"board","buffer":{"title":"Title","content":"secret"}})).unwrap();
        std::fs::write(
            root.path()
                .join(&namespace)
                .join(FileDraftRepository::name(DraftKind::Note, id)),
            "invalid body",
        )
        .unwrap();
        let page = repository.list(DraftKind::Note, 0).unwrap();
        assert_eq!(page.items[0].title, "Title");
        assert!(!page.items[0].corrupt);
        assert!(repository.load(DraftKind::Note, id).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn native_draft_directories_and_files_are_private() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let directory = root.path().join("drafts");
        let namespace = scope(Uuid::now_v7(), "test");
        let repository = FileDraftRepository::open(&directory, &namespace).unwrap();
        let id = Uuid::now_v7();
        repository
            .save(DraftKind::Note, id, &serde_json::json!({"text":"private"}))
            .unwrap();
        for path in [directory.clone(), directory.join(&namespace)] {
            assert_eq!(
                std::fs::metadata(path).unwrap().permissions().mode() & 0o777,
                0o700
            );
        }
        assert_eq!(
            std::fs::metadata(
                directory
                    .join(namespace)
                    .join(FileDraftRepository::name(DraftKind::Note, id))
            )
            .unwrap()
            .permissions()
            .mode()
                & 0o777,
            0o600
        );
    }
    #[test]
    fn rejects_untrusted_identity_scope_and_oversized_draft() {
        let root = tempfile::tempdir().unwrap();
        assert!(FileDraftRepository::open(root.path(), "../product").is_err());
        assert!(serde_json::from_value::<DraftRequest>(
            serde_json::json!({"operation":"load","kind":"note","id":"../product"})
        )
        .is_err());
        let repository = Arc::new(
            FileDraftRepository::open(root.path(), &scope(Uuid::now_v7(), "test")).unwrap(),
        );
        let service = LocalDraftService::new(repository);
        assert!(service
            .execute(DraftRequest::Save {
                kind: DraftKind::Note,
                id: Uuid::now_v7(),
                value: Value::String("x".repeat(8 * 1024 * 1024))
            })
            .is_err());
    }
}
#[cfg(test)]
mod board_text_tests {
    use super::*;
    #[test]
    fn board_text_drafts_are_distinct_and_report_actual_dirty_state() {
        let id = Uuid::now_v7();
        let value = serde_json::json!({"format":"board-text","boardId":Uuid::now_v7(),"buffer":{"content":"A canvas text"},"dirty":false});
        let row = summary(id, &value, false);
        assert_eq!(row.workflow, "board-text");
        assert_eq!(row.title, "A canvas text");
        assert!(!row.dirty);
        assert!(!row.corrupt);
    }
}
