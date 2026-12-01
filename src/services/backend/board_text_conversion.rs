use super::*;
use crate::dto::{
    board_texts::{ChangeConversion, ConvertBoardText},
    notes::CreateNote,
};

/// Escape authored text as literal Markdown, including whitespace and HTML.
fn markdown(content: &str) -> String {
    let mut out = String::new();
    for ch in content.chars() {
        match ch {
            '\n' => out.push_str("  \n"),
            '\r' => out.push_str("&#13;"),
            '\t' => out.push_str("&#9;"),
            ' ' => out.push_str("&#32;"),
            c if c.is_ascii_punctuation() => {
                out.push('\\');
                out.push(c);
            }
            c => out.push(c),
        }
    }
    out
}
fn conflict() -> Failure {
    Failure::new("version_conflict", "The text or converted note has changed")
}
pub(super) fn mutate(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome> {
    let records = &mut unit.records;
    let id = c.id("textId")?;
    let old = board_texts::record(records, id)?.clone();
    let board = value_id(&old.data["boardId"])?;
    active(records, "boards", board)?;
    check_version(&old, c.expected_version)?;
    if old.deleted_at.is_some() {
        return Err(Failure::missing());
    }
    let (note_id, conversion_id) = if c.operation == "convertBoardTextToNote" {
        if !old.data["convertedAt"].is_null() {
            return Err(conflict());
        }
        let input: ConvertBoardText =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        let note_id = note_creation::create_in(
            records,
            c,
            board,
            CreateNote {
                title: input.title,
                content: markdown(old.data["content"].as_str().unwrap_or_default()),
                status_id: input.status_id,
            },
        )?;
        let conversion_id = Uuid::now_v7();
        let note = records.get("notes", note_id)?.clone();
        let text = records.rows.get_mut(&("board_texts", id)).unwrap();
        text.touch();
        text.data["convertedAt"] = json!(text.updated_at);
        text.data["convertedNoteId"] = json!(note_id);
        text.data["conversionId"] = json!(conversion_id);
        text.data["_conversion"] = json!({"conversionId":conversion_id,"noteId":note_id,"state":"applied","textVersion":text.version,"noteVersion":note.version,"noteData":note.data});
        (note_id, conversion_id)
    } else {
        let input: ChangeConversion =
            serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
        let receipt = &old.data["_conversion"];
        let undo = c.operation == "undoBoardTextConversion";
        if receipt["conversionId"] != json!(input.conversion_id)
            || receipt["textVersion"] != old.version
            || receipt["state"] != if undo { "applied" } else { "undone" }
        {
            return Err(conflict());
        }
        let note_id = value_id(&receipt["noteId"])?;
        let note = records.rows.get(&("notes", note_id)).ok_or_else(conflict)?;
        if note.reference("boardId") != Some(board)
            || (undo && old.data["convertedNoteId"] != json!(note_id))
            || note.version != input.expected_note_version
            || receipt["noteVersion"] != note.version
            || receipt["noteData"] != note.data
            || note.archived_at.is_some()
            || note.deleted_at.is_some() == undo
        {
            return Err(conflict());
        }
        if !undo {
            notes::destination(records, board, value_id(&note.data["statusId"])?)?;
        }
        let note = records.rows.get_mut(&("notes", note_id)).unwrap();
        note.touch();
        note.deleted_at = if undo { Some(note.updated_at) } else { None };
        let note_version = note.version;
        let text = records.rows.get_mut(&("board_texts", id)).unwrap();
        text.touch();
        text.data["convertedAt"] = if undo {
            Value::Null
        } else {
            json!(text.updated_at)
        };
        text.data["convertedNoteId"] = if undo { Value::Null } else { json!(note_id) };
        text.data["_conversion"]["state"] = json!(if undo { "undone" } else { "applied" });
        text.data["_conversion"]["textVersion"] = json!(text.version);
        text.data["_conversion"]["noteVersion"] = json!(note_version);
        (note_id, input.conversion_id)
    };
    let text = records.rows.get_mut(&("board_texts", id)).unwrap();
    text.data["updatedBy"] = c.actor()?.value();
    let value = board_texts::public(text);
    let mut frame = value["frame"].clone();
    frame["w"] = json!(frame["w"].as_f64().unwrap().max(240.));
    frame["h"] = json!(frame["h"].as_f64().unwrap().max(180.));
    Ok(Outcome::data(
        json!({"text":value,"note":records.rows.get(&("notes",note_id)).unwrap().value(),"conversionId":conversion_id,"suggestedFrame":frame}),
    ))
}
#[cfg(test)]
mod conversion_backend_regressions {
 use super::*;
 #[test]
 fn maximum_punctuation_text_converts_without_expansion_failure(){
  let input=".".repeat(65536);let output=markdown(&input);
  crate::dto::notes::validate_note_fields("Text",&output).unwrap();
  let text:String=pulldown_cmark::Parser::new(&output).filter_map(|e|if let pulldown_cmark::Event::Text(s)=e{Some(s.into_string())}else{None}).collect();assert_eq!(text,input);
 }
}
