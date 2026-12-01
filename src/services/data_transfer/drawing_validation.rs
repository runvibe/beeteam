//! Board drawing relationships and immutable raster metadata in portable archives.
use super::validation::uuid;
use crate::{
    dto::{
        board_objects::{validate_object, Endpoint, ObjectDocument, ObjectGeometry, TargetKind},
        data_transfer::Manifest,
    },
    repositories::transfer::archive::ArchiveStore,
};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use uuid::Uuid;
pub fn inspect(store: &ArchiveStore, id: Uuid, manifest: &Manifest) -> Result<()> {
    let started=std::time::Instant::now();
    let mut targets = BTreeMap::new();
    let mut bindings = Vec::new();
    let mut asset_links = Vec::new();
    let mut assets = BTreeMap::new();
    for table in [
        "tasks",
        "notes",
        "board_texts",
        "board_objects",
        "board_assets",
    ] {
        for row in store.row_iter(id, table)? {
            store.check(id,started)?;
            let row = row?;
            let data = &row["data"];
            let rid = uuid(&row["id"])?;
            let board = uuid(&data["boardId"])?;
            let kind = match table {
                "tasks" => "task",
                "notes" => "note",
                "board_texts" => "text",
                _ => data["kind"].as_str().unwrap_or(""),
            };
            targets.insert((kind.to_string(), rid), board);
            if table == "board_objects" {
                let d: ObjectDocument = serde_json::from_value(
                    json!({"kind":data["kind"],"geometry":data["geometry"],"style":data["style"]}),
                )?;
                validate_object(&d).map_err(|_| anyhow::anyhow!("invalid_board_object"))?;
                let mut preview = data["geometry"].clone();
                if let Some(samples) = preview.get_mut("samples").and_then(Value::as_array_mut) {
                    if samples.len() > 128 {
                        let n = samples.len();
                        *samples = (0..128)
                            .map(|i| samples[i * (n - 1) / 127].clone())
                            .collect();
                    }
                }
                ensure!(
                    data["_previewGeometry"] == preview,
                    "invalid_object_preview"
                );
                match d.geometry {
                    ObjectGeometry::Line(line) => {
                        for e in [line.start, line.end] {
                            if let Endpoint::Bound { target, .. } = e {
                                let kind = match target.kind {
                                    TargetKind::Task => "task",
                                    TargetKind::Note => "note",
                                    TargetKind::Text => "text",
                                    TargetKind::Shape => "shape",
                                    TargetKind::Image => "image",
                                };
                                bindings.push((board, kind.to_string(), target.id));
                            }
                        }
                    }
                    ObjectGeometry::Image(g) => {
                        asset_links.push((board, g.asset_id, data["asset"].clone()))
                    }
                    _ => {}
                }
            }
            if table == "board_assets" {
                let content = uuid(&data["contentId"])?;
                let thumbnail = uuid(&data["thumbnailContentId"])?;
                let entry = manifest
                    .entries
                    .get(&format!("blobs/{content}.bin"))
                    .context("missing_asset_blob")?;
                ensure!(
                    entry.sha256 == data["sha256"].as_str().unwrap_or("")
                        && Some(entry.bytes) == data["sizeBytes"].as_u64()
                        && entry.bytes <= 20 * 1024 * 1024,
                    "invalid_asset_hash_or_size"
                );
                ensure!(
                    manifest
                        .entries
                        .contains_key(&format!("blobs/{thumbnail}.bin")),
                    "missing_asset_thumbnail"
                );
                let w = data["width"].as_u64().context("invalid_asset_width")?;
                let h = data["height"].as_u64().context("invalid_asset_height")?;
                ensure!(
                    (1..=8192).contains(&w)
                        && (1..=8192).contains(&h)
                        && w * h <= 16_000_000
                        && data["mediaType"] == "image/png",
                    "invalid_asset_dimensions"
                );
                ensure!(
                    data["contentPath"] == format!("/api/v2/board-assets/{rid}/content")
                        && data["thumbnailPath"] == format!("/api/v2/board-assets/{rid}/thumbnail"),
                    "invalid_asset_path"
                );
                let mut public = data.clone();
                public.as_object_mut().unwrap().remove("contentId");
                public.as_object_mut().unwrap().remove("thumbnailContentId");
                for key in [
                    "id",
                    "version",
                    "createdAt",
                    "updatedAt",
                    "archivedAt",
                    "deletedAt",
                ] {
                    public[key] = row[key].clone();
                }
                assets.insert(rid, (board, public));
            }
        }
    }
    for (board, kind, target) in bindings {
        ensure!(
            targets.get(&(kind, target)) == Some(&board),
            "object_target_board_mismatch"
        );
    }
    for (board, asset, snapshot) in asset_links {
        let stored = assets.get(&asset).context("missing_board_asset")?;
        ensure!(stored.0 == board, "object_asset_board_mismatch");
        ensure!(snapshot == stored.1, "invalid_object_asset_snapshot");
    }
    Ok(())
}
