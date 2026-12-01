use super::*;
use crate::dto::notes::{self, ArchiveNote, CreateNote, MoveNote, UpdateNote};
use serde::de::DeserializeOwned;

fn input<T: DeserializeOwned>(c: &Command) -> Result<T> {
    serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))
}
fn destination(records: &Records, board: Uuid, status: Uuid) -> Result<()> {
    if active(records, "statuses", status)?.reference("boardId") != Some(board) {
        return Err(Failure::missing());
    }
    Ok(())
}

/// The serialized UnitOfWork orders only active notes in the destination column.
fn position(
    records: &mut Records,
    status: Uuid,
    moving: Option<Uuid>,
    before: Option<Uuid>,
) -> Result<String> {
    let mut siblings: Vec<_> = records
        .list("notes")
        .into_iter()
        .filter(|n| {
            n.reference("statusId") == Some(status)
                && n.archived_at.is_none()
                && Some(n.id) != moving
        })
        .map(|n| {
            (
                n.data["position"].as_str().unwrap_or_default().to_owned(),
                n.id,
            )
        })
        .collect();
    siblings.sort();
    let index = match before {
        Some(anchor) => siblings
            .iter()
            .position(|(_, id)| *id == anchor)
            .ok_or_else(|| {
                Failure::invalid("Anchor must be another active note in the destination column")
            })?,
        None => siblings.len(),
    };
    const STEP: u64 = 1024;
    let rank_at = |at: usize| {
        siblings.get(at).and_then(|(rank, _)| {
            (rank.len() == 20)
                .then(|| rank.parse::<u64>().ok())
                .flatten()
        })
    };
    let lower = index.checked_sub(1).map_or(Some(0), rank_at);
    let upper = rank_at(index);
    let gap = match (lower, upper) {
        (Some(left), Some(right)) if right.saturating_sub(left) > 1 => {
            Some(left + (right - left) / 2)
        }
        (Some(left), None) if index == siblings.len() => left.checked_add(STEP),
        _ => None,
    };
    if let Some(rank) = gap {
        return Ok(format!("{rank:020}"));
    }
    // Only crowded or imported ranks need rebalancing. Keep unaffected versions stable.
    for (ordinal, (previous, id)) in siblings.into_iter().enumerate() {
        let order = ordinal + 1 + usize::from(ordinal >= index);
        let next = format!("{:020}", order as u64 * STEP);
        if previous != next {
            let peer = records.get_mut("notes", id)?;
            peer.data["position"] = json!(next);
            peer.touch();
        }
    }
    Ok(format!("{:020}", (index as u64 + 1) * STEP))
}
pub(super) fn mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome> {
    let records = &mut unit.records;
    if c.operation == "createNote" {
        let note: CreateNote = input(c)?;
        let board = c.id("boardId")?;
        active(records, "boards", board)?;
        destination(records, board, note.status_id)?;
        notes::validate_note_fields(&note.title, &note.content)?;
        let rank = position(records, note.status_id, None, None)?;
        let id = records.insert(Record::new("notes",json!({
            "boardId":board,"statusId":note.status_id,"title":note.title.trim(),
            "content":note.content,"contentFormat":"markdown","excerpt":notes::excerpt(&note.content),
            "createdBy":c.actor()?.value(),"position":rank
        })));
        card_order::place(records, "notes", id, board, note.status_id, None)?;
        return outcome(records, "notes", id, true);
    }
    let id = c.id("noteId")?;
    let old = records.get("notes", id)?;
    let board = value_id(&old.data["boardId"])?;
    let status = value_id(&old.data["statusId"])?;
    active(records, "boards", board)?;
    check_version(old, c.expected_version)?;
    match c.operation.as_str() {
        "updateNote" => {
            active(records, "notes", id)?;
            let update: UpdateNote = input(c)?;
            let title = update
                .title
                .as_deref()
                .unwrap_or_else(|| old.data["title"].as_str().unwrap());
            let content = update
                .content
                .as_deref()
                .unwrap_or_else(|| old.data["content"].as_str().unwrap());
            notes::validate_note_fields(title, content)?;
            let note = records.get_mut("notes", id)?;
            if let Some(title) = update.title {
                note.data["title"] = json!(title.trim());
            }
            if let Some(content) = update.content {
                note.data["excerpt"] = json!(notes::excerpt(&content));
                note.data["content"] = json!(content);
            }
        }
        "moveNote" => {
            active(records, "notes", id)?;
            let movement: MoveNote = input(c)?;
            destination(records, board, movement.status_id)?;
            let anchor = card_order::anchor(&c.body, "beforeNoteId")?;
            // Legacy anchors remain note-only; generic anchors may be either kind.
            let rank = position(
                records,
                movement.status_id,
                Some(id),
                if c.body.get("beforeCardId").is_some() {
                    None
                } else {
                    movement.before_note_id
                },
            )?;
            let _ = movement.before_card_id;
            card_order::place(records, "notes", id, board, movement.status_id, anchor)?;
            let note = records.get_mut("notes", id)?;
            note.data["statusId"] = json!(movement.status_id);
            note.data["position"] = json!(rank);
        }
        "archiveNote" => {
            let change: ArchiveNote = input(c)?;
            if change.archived && change.restore_status_id.is_some() {
                return Err(Failure::invalid(
                    "restoreStatusId applies only to restoration",
                ));
            }
            if !change.archived {
                let target = change.restore_status_id.unwrap_or(status);
                destination(records, board, target)?;
                if old.archived_at.is_some() {
                    let rank = position(records, target, Some(id), None)?;
                    let note = records.get_mut("notes", id)?;
                    note.data["position"] = json!(rank);
                    note.data["statusId"] = json!(target);
                    card_order::place(records, "notes", id, board, target, None)?;
                } else if target != status {
                    return Err(Failure::invalid(
                        "Use move to change the column of an active note",
                    ));
                }
            }
            if !change.archived {
                records.get_mut("notes", id)?.archived_at = None;
            }
        }
        "deleteNote" => {}
        _ => return Err(Failure::missing()),
    }
    let note = records.get_mut("notes", id)?;
    note.touch();
    if c.operation == "archiveNote" && c.body["archived"] == true {
        note.archived_at = Some(note.updated_at);
    }
    if c.operation == "deleteNote" {
        note.deleted_at = Some(note.updated_at);
    }
    Ok(Outcome::data(note.value()))
}
pub(super) async fn list(unit: &mut UnitOfWork, c: &Command) -> Result<Value> {
    if c.operation == "listBoardCards" && !c.query.contains_key("statusId") {
        return Err(Failure::invalid(
            "statusId is required for a mixed column page",
        ));
    }
    let selected = unit.board_cards(c).await?;
    let mut items = Vec::with_capacity(selected.entries.len());
    for (table, id) in selected.entries {
        let item = selected.records.get(table, id)?.value();
        items.push(if table == "tasks" {
            json!({"kind":"task","task":queries::resource(&selected.records,"tasks",id)?})
        } else if c.operation == "listBoardCards" {
            json!({"kind":"note","note":item})
        } else {
            item
        });
    }
    let total = selected.note_total + selected.task_total;
    let next = selected.offset + items.len();
    Ok(
        json!({"items":items,"noteTotal":selected.note_total,"taskTotal":selected.task_total,
        "total":total,"offset":selected.offset,"limit":selected.limit,"hasMore":next<total,
        "nextOffset":if next<total {Some(next)}else{None}}),
    )
}
