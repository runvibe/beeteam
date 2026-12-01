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
pub struct LayoutItem {
    pub id: Uuid,
    pub x: u64,
    pub y: u64,
    pub w: u64,
    pub h: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Variant {
    pub columns: u64,
    pub items: Vec<LayoutItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub clamped_large_ids: Vec<Uuid>,
}
impl Variant {
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        self.columns > 0
            && self.columns < (1u64 << 53)
            && self.items.iter().all(|i| {
                ids.insert(i.id)
                    && i.w > 0
                    && i.x.checked_add(i.w).is_some_and(|end| end <= self.columns)
                    && i.y < (1u64 << 53)
                    && (8..=64).contains(&i.h)
            })
            && (self.clamped_large_ids.is_empty() || self.columns == 1)
            && self.clamped_large_ids.iter().all(|id| ids.remove(id))
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GridMode {
    Auto,
    Free,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Camera {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FreeCard {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub z: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FreeLayout {
    pub camera: Camera,
    pub cards: HashMap<Uuid, FreeCard>,
}
impl FreeLayout {
    fn valid(&self) -> bool {
        let coordinate = |n: f64| (-1_000_000.0..=1_000_000.0).contains(&n);
        coordinate(self.camera.x)
            && coordinate(self.camera.y)
            && (0.00001..=2.0).contains(&self.camera.scale)
            && self.cards.values().all(|c| {
                coordinate(c.x)
                    && coordinate(c.y)
                    && (240.0..=2400.0).contains(&c.w)
                    && (180.0..=2000.0).contains(&c.h)
                    && c.z < (1u64 << 53)
            })
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BoardPreferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layouts_by_columns: Option<HashMap<String, Variant>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grid_mode: Option<GridMode>,
    #[serde(
        default,
        deserialize_with = "deserialize_free_layout",
        skip_serializing_if = "Option::is_none"
    )]
    pub free_layout: Option<FreeLayout>,
    pub schema_version: u8,
    pub selected_view: BoardView,
    pub ordered_card_ids: Vec<Uuid>,
    pub size_by_card_id: HashMap<Uuid, CardSize>,
    pub revision: u64,
}
// An omitted canvas is valid before the first Free visit. A present canvas must decode in full.
fn deserialize_free_layout<'de, D>(deserializer: D) -> Result<Option<FreeLayout>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    FreeLayout::deserialize(deserializer).map(Some)
}
impl BoardPreferences {
    pub fn valid(&self) -> bool {
        (match (self.schema_version, &self.layouts_by_columns) {
            (1, None) => true,
            (2 | 3, Some(variants)) => variants
                .iter()
                .all(|(key, v)| key == &v.columns.to_string() && v.valid()),
            _ => false,
        }) && (match (&self.grid_mode, &self.free_layout, self.schema_version) {
            (None, None, 1 | 2) => true,
            (Some(GridMode::Auto), None, 3) => true,
            (Some(_), Some(f), 3) => f.valid(),
            _ => false,
        }) && self.revision < (1u64 << 53)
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
