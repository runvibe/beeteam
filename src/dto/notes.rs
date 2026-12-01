use super::backend::{Failure, Result};
use pulldown_cmark::{Event, Options, Parser};
use serde::Deserialize;
use uuid::Uuid;

pub fn validate_card_anchor(body: &serde_json::Value, legacy: &str, required: bool) -> Result<()> {
    let shared = body.get("beforeCardId").is_some();
    let legacy = body.get(legacy).is_some();
    if (shared && legacy) || (required && !shared && !legacy) {
        return Err(Failure::invalid(
            "Supply one card anchor: beforeCardId or the legacy field",
        ));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateNote {
    pub title: String,
    pub content: String,
    pub status_id: Uuid,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateNote {
    pub title: Option<String>,
    pub content: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoveNote {
    pub status_id: Uuid,
    pub before_note_id: Option<Uuid>,
    pub before_card_id: Option<Uuid>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArchiveNote {
    pub archived: bool,
    pub restore_status_id: Option<Uuid>,
}
pub fn validate_note_fields(title: &str, content: &str) -> Result<()> {
    if title.contains('\0') || content.contains('\0') {
        return Err(Failure::invalid("Notes cannot contain U+0000"));
    }
    if !(1..=256).contains(&title.trim().chars().count()) {
        return Err(Failure::invalid("Note title requires 1 to 256 characters"));
    }
    if content.len() > 262_144 {
        return Err(Failure::invalid("Note content exceeds 262144 UTF-8 bytes"));
    }
    Ok(())
}

/// Extract display text without rendering HTML, links or images. Whitespace uses one space.
pub fn excerpt(content: &str) -> String {
    let mut text = String::new();
    for event in Parser::new_ext(
        content,
        Options::ENABLE_GFM
            | Options::ENABLE_TABLES
            | Options::ENABLE_STRIKETHROUGH
            | Options::ENABLE_TASKLISTS,
    ) {
        match event {
            Event::Text(value) | Event::Code(value) => text.push_str(&value),
            Event::End(tag)
                if matches!(
                    tag,
                    pulldown_cmark::TagEnd::Paragraph
                        | pulldown_cmark::TagEnd::Heading(_)
                        | pulldown_cmark::TagEnd::Item
                        | pulldown_cmark::TagEnd::CodeBlock
                        | pulldown_cmark::TagEnd::TableCell
                ) =>
            {
                text.push(' ')
            }
            Event::SoftBreak | Event::HardBreak | Event::Rule => text.push(' '),
            _ => {}
        }
    }
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_measure_title_characters_and_content_bytes() {
        assert!(validate_note_fields(&"😀".repeat(256), &"é".repeat(131072)).is_ok());
        assert!(validate_note_fields(&"😀".repeat(257), "").is_err());
        assert!(validate_note_fields(" ", "").is_err());
        assert!(validate_note_fields("A\0B", "").is_err());
        assert!(validate_note_fields("A", "B\0C").is_err());
        assert!(validate_note_fields("Title", &format!("{}x", "é".repeat(131072))).is_err());
        assert_eq!(
            excerpt("# A **bold** [link](https://example.org)\n\n<script>active</script>"),
            "A bold link"
        );
        assert_eq!(excerpt(&"😀".repeat(170)).chars().count(), 160);
    }
}
