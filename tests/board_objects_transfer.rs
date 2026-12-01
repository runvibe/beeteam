use beeteam::{
    repositories::transfer::archive::{ArchiveStore, Limits},
    services::data_transfer::validation::inspect,
};
use serde_json::json;
use uuid::Uuid;
#[test]
fn format_four_requires_graphics_and_rejects_cross_board_targets() {
    let dir = tempfile::tempdir().unwrap();
    let store = ArchiveStore::new(dir.path().into(), Limits::default()).unwrap();
    let id = Uuid::now_v7();
    store.create_stage(id).unwrap();
    let board = Uuid::now_v7();
    let other = Uuid::now_v7();
    let shape = Uuid::now_v7();
    let agent = Uuid::now_v7();
    let team = Uuid::now_v7();
    let style = json!({"color":"default","width":2,"fill":"none","opacity":1,"dash":"solid","start":"none","end":"none"});
    let geom = json!({"frame":{"x":0,"y":0,"w":120,"h":120,"z":0},"shape":"rectangle"});
    let line = json!({"start":{"kind":"bound","target":{"kind":"shape","id":shape},"anchor":{"side":"top","offset":0.5},"fallback":{"x":0,"y":0}},"end":{"kind":"free","point":{"x":120,"y":120}},"route":"straight","z":0});
    for (table, rid, data) in [
        ("agents", agent, json!({"slug":"agent"})),
        ("teams", team, json!({"slug":"team","leaderId":agent})),
        ("boards", board, json!({"teamId":team})),
        ("boards", other, json!({"teamId":team})),
        (
            "board_objects",
            shape,
            json!({"boardId":other,"kind":"shape","geometry":geom,"style":style,"_previewGeometry":geom}),
        ),
        (
            "board_objects",
            Uuid::now_v7(),
            json!({"boardId":board,"kind":"connector","geometry":line,"style":style,"_previewGeometry":line}),
        ),
    ] {
        store.append(id,&format!("records/{table}.jsonl"),&json!({"id":rid,"data":data,"version":1,"createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z","archivedAt":null,"deletedAt":null})).unwrap();
    }
    let m = store.seal(id, "sqlite", 0).unwrap();
    assert_eq!(m.format_version, 4);
    assert!(m.entries.contains_key("records/board_assets.jsonl"));
    store.validate_archive(id).unwrap();
    assert!(inspect(&store, id, &m, "sqlite")
        .unwrap_err()
        .to_string()
        .contains("object_target_board_mismatch"));
}
