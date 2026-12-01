use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DraftKind {
    Agent,
    Team,
    Board,
    Task,
    Note,
    #[serde(rename = "board-text")]
    BoardText,
    #[serde(rename = "board-object")]
    BoardObject,
}
impl DraftKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Agent => "agent",
            Self::Team => "team",
            Self::Board => "board",
            Self::Task => "task",
            Self::Note => "note",
            Self::BoardText => "board-text",
            Self::BoardObject => "board-object",
        }
    }
}
#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "lowercase", deny_unknown_fields)]
pub enum DraftRequest {
    Load {
        kind: DraftKind,
        id: Uuid,
    },
    Save {
        kind: DraftKind,
        id: Uuid,
        value: Value,
    },
    Remove {
        kind: DraftKind,
        id: Uuid,
    },
    List {
        kind: DraftKind,
        #[serde(default)]
        offset: usize,
    },
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftSummary {
    pub id: Uuid,
    pub workflow: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub board_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    pub dirty: bool,
    pub pending: bool,
    pub completed: bool,
    pub operation_only: bool,
    pub corrupt: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSummaryPage {
    pub items: Vec<DraftSummary>,
    pub next_offset: Option<usize>,
}
