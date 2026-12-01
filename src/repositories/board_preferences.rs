use crate::dto::board_preferences::{BoardPreferences, Reply};
use anyhow::{ensure, Result};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use fs2::FileExt;
use std::{
    io::{ErrorKind, Write},
    path::Path,
};
use uuid::Uuid;

use super::contracts::PreferenceStore;
pub struct FilePreferenceStore(Dir);
impl FilePreferenceStore {
    pub fn open(root: &Path, scope: &str) -> Result<Self> {
        ensure!(
            scope.len() == 64 && scope.bytes().all(|b| b.is_ascii_hexdigit()),
            "invalid_scope"
        );
        std::fs::create_dir_all(root)?;
        let root = Dir::open_ambient_dir(root, ambient_authority())?;
        root.create_dir_all(scope)?;
        #[cfg(unix)]
        {
            use cap_std::fs::PermissionsExt;
            root.set_permissions(scope, cap_std::fs::Permissions::from_mode(0o700))?;
        }
        Ok(Self(root.open_dir(scope)?))
    }
}
impl PreferenceStore for FilePreferenceStore {
    fn access(&self, board: Uuid, change: Option<(u64, &BoardPreferences)>) -> Result<Reply> {
        let lock = self
            .0
            .open_with(
                format!("{board}.lock"),
                OpenOptions::new().read(true).write(true).create(true),
            )?
            .into_std();
        FileExt::lock_exclusive(&lock)?;
        let name = format!("{board}.json");
        let value = match self.0.read(&name) {
            Ok(bytes) => serde_json::from_slice::<BoardPreferences>(&bytes)
                .ok()
                .filter(|p| p.valid()),
            Err(e) if e.kind() == ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        if let Some((revision, next)) = change {
            if value.as_ref().map_or(0, |p| p.revision) != revision {
                return Ok(Reply {
                    applied: false,
                    value,
                });
            }
            let temp = format!("{}.tmp", Uuid::now_v7());
            let result = (|| -> Result<()> {
                let mut file = self
                    .0
                    .open_with(&temp, OpenOptions::new().write(true).create_new(true))?;
                file.write_all(&serde_json::to_vec(next)?)?;
                file.sync_all()?;
                drop(file);
                self.0.rename(&temp, &self.0, &name)?;
                Ok(())
            })();
            if result.is_err() {
                let _ = self.0.remove_file(&temp);
            }
            result?;
            return Ok(Reply {
                applied: true,
                value: Some(next.clone()),
            });
        }
        Ok(Reply {
            applied: true,
            value,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dto::board_preferences::BoardView;
    #[test]
    fn board_preferences_reopen_isolate_and_reject_stale_writers() {
        let root = tempfile::tempdir().unwrap();
        let scope = "a".repeat(64);
        let board = Uuid::now_v7();
        let open = || FilePreferenceStore::open(root.path(), &scope).unwrap();
        let p = BoardPreferences {
            schema_version: 1,
            selected_view: BoardView::Grid,
            ordered_card_ids: vec![Uuid::now_v7()],
            size_by_card_id: Default::default(),
            revision: 1,
        };
        assert!(open().access(board, Some((0, &p))).unwrap().applied);
        let reopened = open().access(board, None).unwrap().value.unwrap();
        assert_eq!(reopened.ordered_card_ids, p.ordered_card_ids);
        assert!(!open().access(board, Some((0, &p))).unwrap().applied);
        assert!(FilePreferenceStore::open(root.path(), &"b".repeat(64))
            .unwrap()
            .access(board, None)
            .unwrap()
            .value
            .is_none());
        std::fs::write(
            root.path().join(&scope).join(format!("{board}.json")),
            b"invalid",
        )
        .unwrap();
        assert!(open().access(board, None).unwrap().value.is_none());
    }
}
