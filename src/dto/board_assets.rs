use super::board_objects::{ObjectFrame, ObjectStyle};
use serde::Deserialize;
pub const MAX_IMAGE_UPLOAD: usize = 10 * 1024 * 1024;
pub const MAX_IMAGE_OUTPUT: usize = 20 * 1024 * 1024;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateBoardImage {
    pub frame: ObjectFrame,
    pub style: ObjectStyle,
    pub alt: String,
    pub lock_aspect: bool,
}
