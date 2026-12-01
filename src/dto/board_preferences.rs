use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BoardView {
    #[default]
    Kanban,
    Grid,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CardSize {
    Small,
    Medium,
    Large,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BoardPreferences {
    pub schema_version: u8,
    pub selected_view: BoardView,
    pub ordered_card_ids: Vec<Uuid>,
    pub size_by_card_id: HashMap<Uuid, CardSize>,
    pub revision: u64,
}
impl BoardPreferences {
    pub fn valid(&self) -> bool {
        self.schema_version == 1
            && self.revision < (1u64 << 53)
            && self.ordered_card_ids.iter().collect::<HashSet<_>>().len()
                == self.ordered_card_ids.len()
    }
}
#[derive(Deserialize)]
#[serde(
    tag = "operation",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Load {
        board_id: Uuid,
    },
    CompareAndSet {
        board_id: Uuid,
        revision: u64,
        value: BoardPreferences,
    },
}
#[derive(Serialize)]
pub struct Reply {
    pub applied: bool,
    pub value: Option<BoardPreferences>,
}
