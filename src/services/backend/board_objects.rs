use super::*;
use crate::dto::board_objects::{
    self, Endpoint, ObjectDocument, ObjectGeometry, ObjectKind, TargetKind, UpdateBoardObject,
};

pub(super) fn record(records: &Records, id: Uuid) -> Result<&Record> {
    records
        .rows
        .get(&("board_objects", id))
        .ok_or_else(Failure::missing)
}
pub(super) fn public(row: &Record) -> Value {
    let mut value = row.value();
    value.as_object_mut().unwrap().remove("_previewGeometry");
    value
}
pub(super) fn get(records: &Records, id: Uuid) -> Result<Value> {
    let row = record(records, id)?;
    records.get("boards", value_id(&row.data["boardId"])?)?;
    Ok(public(row))
}
/// Materialize a bounded read model on writes, so collection reads never load full strokes.
pub(super) fn set_preview(data: &mut Value) {
    let mut geometry = data["geometry"].clone();
    if let Some(samples) = geometry.get_mut("samples").and_then(Value::as_array_mut) {
        if samples.len() > 128 {
            let n = samples.len();
            *samples = (0..128)
                .map(|i| samples[i * (n - 1) / 127].clone())
                .collect();
        }
    }
    data["_previewGeometry"] = geometry;
}
fn target(records: &Records, board: Uuid, e: &Endpoint) -> Result<()> {
    if let Endpoint::Bound { target, .. } = e {
        let table = match target.kind {
            TargetKind::Task => "tasks",
            TargetKind::Note => "notes",
            TargetKind::Text => "board_texts",
            TargetKind::Shape | TargetKind::Image => "board_objects",
        };
        let row = active(records, table, target.id)
            .map_err(|_| Failure::invalid("Connection target is not active"))?;
        if row.reference("boardId") != Some(board) {
            return Err(Failure::invalid(
                "Connection targets must belong to this board",
            ));
        }
        let kind = match target.kind {
            TargetKind::Shape => Some("shape"),
            TargetKind::Image => Some("image"),
            _ => None,
        };
        if kind.is_some_and(|k| row.data["kind"] != k) {
            return Err(Failure::invalid("Invalid connection target kind"));
        }
    }
    Ok(())
}
fn validate_targets(
    records: &Records,
    board: Uuid,
    new: &ObjectGeometry,
    old: Option<&ObjectGeometry>,
) -> Result<()> {
    if let ObjectGeometry::Line(line) = new {
        let old = match old {
            Some(ObjectGeometry::Line(g)) => Some(g),
            _ => None,
        };
        for (e, previous) in [
            (&line.start, old.map(|g| &g.start)),
            (&line.end, old.map(|g| &g.end)),
        ] {
            // Existing unavailable bindings remain valid when only style/other endpoint changes.
            if previous != Some(e) {
                target(records, board, e)?;
            }
        }
    }
    Ok(())
}
pub(super) fn insert(
    unit: &mut UnitOfWork,
    c: &Command,
    board: Uuid,
    d: ObjectDocument,
) -> Result<Value> {
    board_objects::validate_object(&d)?;
    validate_targets(&unit.records, board, &d.geometry, None)?;
    let mut data = serde_json::to_value(d).map_err(|e| Failure::invalid(e.to_string()))?;
    data["boardId"] = json!(board);
    data["createdBy"] = c.actor()?.value();
    data["updatedBy"] = c.actor()?.value();
    set_preview(&mut data);
    let id = unit.records.insert(Record::new("board_objects", data));
    Ok(public(record(&unit.records, id)?))
}
pub(super) fn mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome> {
    if c.operation == "createBoardObject" {
        let d: ObjectDocument =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        if d.kind == ObjectKind::Image {
            return Err(Failure::invalid("Use image upload to create an image"));
        }
        let board = c.id("boardId")?;
        active(&unit.records, "boards", board)?;
        return Ok(Outcome::data(insert(unit, c, board, d)?));
    }
    let id = c.id("objectId")?;
    let old = record(&unit.records, id)?.clone();
    let board = value_id(&old.data["boardId"])?;
    active(&unit.records, "boards", board)?;
    check_version(&old, c.expected_version)?;
    if old.deleted_at.is_some() && c.operation != "restoreBoardObject" {
        return Err(Failure::missing());
    }
    let mut data = old.data.clone();
    if c.operation == "updateBoardObject" {
        let update: UpdateBoardObject =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        if update.geometry.is_none() && update.style.is_none() {
            return Err(Failure::invalid("Supply geometry or style"));
        }
        let prior: ObjectGeometry = serde_json::from_value(data["geometry"].clone())
            .map_err(|e| Failure::invalid(e.to_string()))?;
        if let Some(g) = update.geometry {
            if let (ObjectGeometry::Image(a), ObjectGeometry::Image(b)) = (&prior, &g) {
                if a.asset_id != b.asset_id {
                    return Err(Failure::invalid("Image asset is immutable"));
                }
            }
            validate_targets(&unit.records, board, &g, Some(&prior))?;
            data["geometry"] = serde_json::to_value(g).unwrap();
        }
        if let Some(s) = update.style {
            data["style"] = serde_json::to_value(s).unwrap();
        }
        let d: ObjectDocument = serde_json::from_value(
            json!({"kind":data["kind"],"geometry":data["geometry"],"style":data["style"]}),
        )
        .map_err(|e| Failure::invalid(e.to_string()))?;
        board_objects::validate_object(&d)?;
        set_preview(&mut data);
    } else if !matches!(
        c.operation.as_str(),
        "deleteBoardObject" | "restoreBoardObject"
    ) {
        return Err(Failure::missing());
    }
    data["updatedBy"] = c.actor()?.value();
    let row = unit.records.rows.get_mut(&("board_objects", id)).unwrap();
    row.data = data;
    row.touch();
    if c.operation == "deleteBoardObject" {
        row.deleted_at = Some(row.updated_at);
    }
    if c.operation == "restoreBoardObject" {
        row.deleted_at = None;
    }
    Ok(Outcome::data(public(row)))
}
