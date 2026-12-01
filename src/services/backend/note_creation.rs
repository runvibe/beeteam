use super::*;
use crate::dto::notes::CreateNote;
pub(super) fn create_in(records:&mut Records,c:&Command,board:Uuid,note:CreateNote)->Result<Uuid>{
        active(records, "boards", board)?;
        notes::destination(records, board, note.status_id)?;
        crate::dto::notes::validate_note_fields(&note.title, &note.content)?;
        let rank = notes::position(records, note.status_id, None, None)?;
        let id = records.insert(Record::new("notes",json!({
            "boardId":board,"statusId":note.status_id,"title":note.title.trim(),
            "content":note.content,"contentFormat":"markdown","excerpt":crate::dto::notes::excerpt(&note.content),
            "createdBy":c.actor()?.value(),"position":rank
        })));
        card_order::place(records, "notes", id, board, note.status_id, None)?;
Ok(id)
}
