use super::backend::{Failure, Result};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextStyle {
    pub font_size: u32,
    pub font_weight: u32,
    pub align: String,
    pub color: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TextFrame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub z: u64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreateBoardText {
    pub content: String,
    pub style: TextStyle,
    pub frame: TextFrame,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateBoardText {
    pub content: Option<String>,
    pub style: Option<TextStyle>,
    pub frame: Option<TextFrame>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConvertBoardText {
    pub title: String,
    pub status_id: Uuid,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangeConversion {
    pub conversion_id: Uuid,
    pub expected_note_version: i64,
}

pub fn validate_text(
    content: &str,
    style: &TextStyle,
    frame: &TextFrame,
    creating: bool,
) -> Result<()> {
    if content.len() > 65536 || content.contains('\0') || (creating && content.trim().is_empty()) {
        return Err(Failure::invalid("Board text requires at most 65536 UTF-8 bytes, no U+0000, and nonblank content on creation"));
    }
    if ![16, 20, 28, 40, 56].contains(&style.font_size)
        || ![400, 700].contains(&style.font_weight)
        || !["left", "center", "right"].contains(&style.align.as_str())
        || ![
            "default", "muted", "accent", "red", "amber", "green", "blue",
        ]
        .contains(&style.color.as_str())
    {
        return Err(Failure::invalid("Invalid board text style"));
    }
    let cell =
        |n: f64, min: f64, max: f64| n.is_finite() && n >= min && n <= max && n % 12.0 == 0.0;
    if !cell(frame.x, -999996.0, 999996.0)
        || !cell(frame.y, -999996.0, 999996.0)
        || !cell(frame.w, 120.0, 2400.0)
        || !cell(frame.h, 48.0, 1992.0)
        || frame.z >= 1 << 53
    {
        return Err(Failure::invalid("Invalid board text frame"));
    }
    Ok(())
}
