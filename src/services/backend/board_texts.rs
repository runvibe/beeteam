use super::*;
use crate::dto::board_texts::{self, CreateBoardText, TextFrame, TextStyle, UpdateBoardText};

pub(super) fn public(record: &Record) -> Value {
    let mut value = record.value();
    value.as_object_mut().unwrap().remove("_conversion");
    value
}
pub(super) fn record(records: &Records, id: Uuid) -> Result<&Record> {
    records
        .rows
        .get(&("board_texts", id))
        .ok_or_else(Failure::missing)
}
pub(super) fn mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome> {
    if matches!(
        c.operation.as_str(),
        "convertBoardTextToNote" | "undoBoardTextConversion" | "redoBoardTextConversion"
    ) {
        return board_text_conversion::mutate(unit, c);
    }
    let records = &mut unit.records;
    if c.operation == "createBoardText" {
        let input: CreateBoardText =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        let board = c.id("boardId")?;
        active(records, "boards", board)?;
        board_texts::validate_text(&input.content, &input.style, &input.frame, true)?;
        let id=records.insert(Record::new("board_texts",json!({"boardId":board,"content":input.content,"style":input.style,"frame":input.frame,"createdBy":c.actor()?.value(),"updatedBy":c.actor()?.value(),"convertedAt":null,"convertedNoteId":null,"conversionId":null})));
        return Ok(Outcome::data(public(record(records, id)?)));
    }
    let id = c.id("textId")?;
    let old = record(records, id)?;
    active(records, "boards", value_id(&old.data["boardId"])?)?;
    check_version(old, c.expected_version)?;
    if !old.data["convertedAt"].is_null() {
        return Err(Failure::new(
            "version_conflict",
            "Text was converted to a note",
        ));
    }
    if old.deleted_at.is_some() && c.operation != "restoreBoardText" {
        return Err(Failure::missing());
    }
    let mut data = old.data.clone();
    if c.operation == "updateBoardText" {
        let update: UpdateBoardText =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        if update.content.is_none() && update.style.is_none() && update.frame.is_none() {
            return Err(Failure::invalid("Supply content, style or frame"));
        }
        if let Some(content) = update.content {
            data["content"] = json!(content);
        }
        if let Some(style) = update.style {
            data["style"] = json!(style);
        }
        if let Some(frame) = update.frame {
            data["frame"] = json!(frame);
        }
        let style: TextStyle = serde_json::from_value(data["style"].clone())
            .map_err(|e| Failure::invalid(e.to_string()))?;
        let frame: TextFrame = serde_json::from_value(data["frame"].clone())
            .map_err(|e| Failure::invalid(e.to_string()))?;
        board_texts::validate_text(
            data["content"].as_str().unwrap_or_default(),
            &style,
            &frame,
            false,
        )?;
    } else if !matches!(c.operation.as_str(), "deleteBoardText" | "restoreBoardText") {
        return Err(Failure::missing());
    }
    data["updatedBy"] = c.actor()?.value();
    let row = records.rows.get_mut(&("board_texts", id)).unwrap();
    row.data = data;
    row.touch();
    if c.operation == "deleteBoardText" {
        row.deleted_at = Some(row.updated_at);
    }
    if c.operation == "restoreBoardText" {
        row.deleted_at = None;
    }
    Ok(Outcome::data(public(row)))
}
