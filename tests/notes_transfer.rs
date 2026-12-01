use beeteam::repositories::transfer::archive::{ArchiveStore, Limits};
use std::io::Write;
use uuid::Uuid;
use zip::{write::SimpleFileOptions, ZipWriter};

#[test]
fn legacy_format_imports_empty_notes_and_new_format_requires_the_group() {
    let directory = tempfile::tempdir().unwrap();
    let store = ArchiveStore::new(directory.path().into(), Limits::default()).unwrap();
    let source = Uuid::now_v7();
    store.create_stage(source).unwrap();
    let manifest = store.seal(source, "sqlite", 0).unwrap();
    assert_eq!(manifest.format_version, 4);
    for (version, include, valid) in [
        (1, false, true),
        (1, true, false),
        (2, false, false),
        (2, true, true),
        (3, true, true),
    ] {
        let mut copy = manifest.clone();
        copy.format_version = version;
        if version<4 {copy.entries.remove("records/board_objects.jsonl");copy.entries.remove("records/board_assets.jsonl");}
        if version < 3 {copy.entries.remove("records/board_texts.jsonl");}
        if !include {
            copy.entries.remove("records/notes.jsonl");
        }
        let id = write_empty_groups(&store, &copy);
        assert_eq!(
            store.validate_archive(id).is_ok(),
            valid,
            "version={version} notes={include}"
        );
        if valid {
            assert!(store.rows(id, "notes").unwrap().is_empty());
        }
    }
}

fn write_empty_groups(store: &ArchiveStore, copy: &beeteam::dto::data_transfer::Manifest) -> Uuid {
    let id = Uuid::now_v7();
    let mut archive = ZipWriter::new(store.upload_file(id).unwrap());
    archive
        .start_file("manifest.json", SimpleFileOptions::default())
        .unwrap();
    archive
        .write_all(&serde_json::to_vec(copy).unwrap())
        .unwrap();
    for name in copy.entries.keys() {
        archive
            .start_file(name, SimpleFileOptions::default())
            .unwrap();
    }
    archive.finish().unwrap();
    id
}

#[test]
fn current_format_requires_all_history_groups_even_when_the_manifest_matches_the_payload() {
    let directory = tempfile::tempdir().unwrap();
    let store = ArchiveStore::new(directory.path().into(), Limits::default()).unwrap();
    let source = Uuid::now_v7();
    store.create_stage(source).unwrap();
    let complete = store.seal(source, "sqlite", 0).unwrap();
    for prefix in [
        "leader_",
        "managed_",
        "task_execution",
        "agent_session_bindings",
        "session_deliveries",
    ] {
        for version in [1, 2] {
            let mut manifest = complete.clone();
            manifest.format_version = version;
            if version<4 {manifest.entries.remove("records/board_objects.jsonl");manifest.entries.remove("records/board_assets.jsonl");}
            if version < 3 {manifest.entries.remove("records/board_texts.jsonl");}
            if version == 1 {
                manifest.entries.remove("records/notes.jsonl");
            }
            let count = manifest.entries.len();
            manifest
                .entries
                .retain(|name, _| !name.starts_with(&format!("records/{prefix}")));
            assert!(manifest.entries.len() < count);
            let id = write_empty_groups(&store, &manifest);
            assert_eq!(
                store.validate_archive(id).is_ok(),
                version == 1,
                "version {version}, omitted {prefix}"
            );
        }
    }
}
