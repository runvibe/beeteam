use crate::dto::board_preferences::{BoardPreferences, Reply};
use anyhow::{ensure, Result};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use fs2::FileExt;
use std::{
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

use super::contracts::PreferenceStore;
pub struct FilePreferenceStore {
    root: PathBuf,
    scope: String,
}
impl FilePreferenceStore {
    pub fn open(root: &Path, scope: &str) -> Result<Self> {
        ensure!(
            scope.len() == 64 && scope.bytes().all(|b| b.is_ascii_hexdigit()),
            "invalid_scope"
        );
        Ok(Self {
            root: root.to_owned(),
            scope: scope.to_owned(),
        })
    }
    fn directory(&self) -> Result<Dir> {
        std::fs::create_dir_all(&self.root)?;
        let root = Dir::open_ambient_dir(&self.root, ambient_authority())?;
        root.create_dir_all(&self.scope)?;
        #[cfg(unix)]
        {
            use cap_std::fs::PermissionsExt;
            root.set_permissions(&self.scope, cap_std::fs::Permissions::from_mode(0o700))?;
        }
        Ok(root.open_dir(&self.scope)?)
    }
}
impl PreferenceStore for FilePreferenceStore {
    fn access(&self, board: Uuid, change: Option<(u64, &BoardPreferences)>) -> Result<Reply> {
        let directory = self.directory()?;
        let lock = directory
            .open_with(
                format!("{board}.lock"),
                OpenOptions::new().read(true).write(true).create(true),
            )?
            .into_std();
        FileExt::lock_exclusive(&lock)?;
        let name = format!("{board}.json");
        let value = match directory.read(&name) {
            Ok(bytes) => {
                let raw = serde_json::from_slice::<serde_json::Value>(&bytes).ok();
                ensure!(
                    !raw.as_ref()
                        .and_then(|v| v.get("schemaVersion"))
                        .and_then(|v| v.as_f64())
                        .is_some_and(|version| version > 3.0),
                    "layout_schema_unsupported"
                );
                let strict = raw
                    .as_ref()
                    .and_then(|v| v.get("schemaVersion"))
                    .and_then(|v| v.as_f64())
                    .is_some_and(|v| v == 2.0 || v == 3.0);
                let decoded = raw
                    .and_then(|v| serde_json::from_value::<BoardPreferences>(v).ok())
                    .filter(|p| p.valid());
                ensure!(!strict || decoded.is_some(), "invalid_layout");
                decoded
            }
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
            ensure!(
                !value
                    .as_ref()
                    .is_some_and(|p| p.schema_version > next.schema_version),
                "layout_schema_downgrade"
            );
            let temp = format!("{}.tmp", Uuid::now_v7());
            let result = (|| -> Result<()> {
                let mut file =
                    directory.open_with(&temp, OpenOptions::new().write(true).create_new(true))?;
                file.write_all(&serde_json::to_vec(next)?)?;
                file.sync_all()?;
                drop(file);
                directory.rename(&temp, &directory, &name)?;
                Ok(())
            })();
            if result.is_err() {
                let _ = directory.remove_file(&temp);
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
    fn board_preferences_optional_path_does_not_block_setup_and_can_recover() {
        let root = tempfile::tempdir().unwrap();
        let layouts = root.path().join("board-layouts");
        std::fs::write(&layouts, b"unavailable directory").unwrap();
        let store = FilePreferenceStore::open(&layouts, &"a".repeat(64)).unwrap();
        let board = Uuid::now_v7();
        assert!(store.access(board, None).is_err());
        std::fs::remove_file(layouts).unwrap();
        assert!(store.access(board, None).unwrap().value.is_none());
    }
    #[test]
    fn board_preferences_v2_roundtrip_and_future_write_protection() {
        let root = tempfile::tempdir().unwrap();
        let scope = "a".repeat(64);
        let board = Uuid::now_v7();
        let open = || FilePreferenceStore::open(root.path(), &scope).unwrap();
        let raw = serde_json::json!({
            "schemaVersion": 2, "revision": 1, "selectedView": "grid",
            "orderedCardIds": [], "sizeByCardId": {},
            "layoutsByColumns": {"2": {"columns": 2, "items": [
                {"id": board, "x": 0, "y": 32, "w": 2, "h": 12}
            ]}}
        });
        let p: BoardPreferences = serde_json::from_value(raw.clone()).unwrap();
        assert!(p.valid());
        assert!(open().access(board, Some((0, &p))).unwrap().applied);
        assert_eq!(
            serde_json::to_value(open().access(board, None).unwrap().value.unwrap()).unwrap(),
            raw
        );
        let path = root.path().join(&scope).join(format!("{board}.json"));
        let mut invalid = raw.clone();
        invalid["layoutsByColumns"]["2"]["items"][0]["h"] = serde_json::json!(1);
        let bad_bytes = serde_json::to_vec_pretty(&invalid).unwrap();
        std::fs::write(&path, &bad_bytes).unwrap();
        assert!(open().access(board, None).is_err());
        assert!(open().access(board, Some((0, &p))).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bad_bytes);
        let future = br#"{"schemaVersion":300,"unknown":true}"#;
        std::fs::write(&path, future).unwrap();
        assert!(open().access(board, None).is_err());
        assert!(open().access(board, Some((0, &p))).is_err());
        assert_eq!(std::fs::read(path).unwrap(), future);
    }
    #[test]
    fn board_preferences_v3_roundtrip_and_invalid_canvas_write_protection() {
        let root = tempfile::tempdir().unwrap();
        let scope = "b".repeat(64);
        let board = Uuid::now_v7();
        let store = FilePreferenceStore::open(root.path(), &scope).unwrap();
        let raw = serde_json::json!({
            "schemaVersion":3,"revision":1,"selectedView":"grid","gridMode":"free",
            "orderedCardIds":[board],"sizeByCardId":{},"layoutsByColumns":{},
            "freeLayout":{"camera":{"x":-10.0,"y":15.0,"scale":0.00001},
            "cards":{board.to_string():{"x":-1000000.0,"y":200.5,"w":240.0,"h":180.0,"z":7}}}
        });
        let p: BoardPreferences = serde_json::from_value(raw.clone()).unwrap();
        assert!(p.valid());
        assert!(store.access(board, Some((0, &p))).unwrap().applied);
        assert_eq!(
            serde_json::to_value(store.access(board, None).unwrap().value.unwrap()).unwrap(),
            raw
        );
        let path = root.path().join(scope).join(format!("{board}.json"));
        for (pointer, invalid) in [
            (
                "/freeLayout/camera/scale".to_owned(),
                serde_json::json!(2.1),
            ),
            (
                format!("/freeLayout/cards/{board}/x"),
                serde_json::json!(-1000001),
            ),
            (
                format!("/freeLayout/cards/{board}/h"),
                serde_json::json!(179),
            ),
            ("/gridMode".to_owned(), serde_json::json!("other")),
        ] {
            let mut bad = raw.clone();
            *bad.pointer_mut(&pointer).unwrap() = invalid;
            let bytes = serde_json::to_vec(&bad).unwrap();
            std::fs::write(&path, &bytes).unwrap();
            assert!(store.access(board, None).is_err());
            assert!(store.access(board, Some((1, &p))).is_err());
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
        }
    }
    #[test]
    fn board_preferences_v3_preserves_unknown_nested_fields_and_null_canvas() {
        let root = tempfile::tempdir().unwrap();
        let scope = "a".repeat(64);
        let board = Uuid::now_v7();
        let store = FilePreferenceStore::open(root.path(), &scope).unwrap();
        let auto = serde_json::json!({
            "schemaVersion":3,"revision":1,"selectedView":"grid","gridMode":"auto",
            "orderedCardIds":[board],"sizeByCardId":{},"layoutsByColumns":{"1":{"columns":1,
              "items":[{"id":board,"x":0,"y":0,"w":1,"h":8}]}}
        });
        let valid: BoardPreferences = serde_json::from_value(auto.clone()).unwrap();
        assert!(valid.valid());
        store.access(board, Some((0, &valid))).unwrap();
        let path = root.path().join(scope).join(format!("{board}.json"));
        let mut variant = auto.clone();
        variant["layoutsByColumns"]["1"]["unknown"] = true.into();
        let mut item = auto.clone();
        item["layoutsByColumns"]["1"]["items"][0]["unknown"] = true.into();
        let mut null = auto;
        null["freeLayout"] = serde_json::Value::Null;
        for invalid in [variant, item, null] {
            let bytes = serde_json::to_vec_pretty(&invalid).unwrap();
            std::fs::write(&path, &bytes).unwrap();
            assert!(store.access(board, None).is_err());
            assert!(store.access(board, Some((1, &valid))).is_err());
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
        }
    }
    #[test]
    fn board_preferences_reopen_isolate_and_reject_stale_writers() {
        let root = tempfile::tempdir().unwrap();
        let scope = "a".repeat(64);
        let board = Uuid::now_v7();
        let open = || FilePreferenceStore::open(root.path(), &scope).unwrap();
        let p = BoardPreferences {
            schema_version: 1,
            grid_mode: None,
            free_layout: None,
            layouts_by_columns: None,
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
