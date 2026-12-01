use super::backend::{Failure, Result};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const MAX_DOCUMENT_BYTES: usize = 512 * 1024;
pub const MAX_SAMPLES: usize = 8192;
pub const WORLD_LIMIT: f64 = 999996.0;
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ObjectKind {
    Stroke,
    Shape,
    Arrow,
    Connector,
    Image,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectFrame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub z: u64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TargetKind {
    Task,
    Note,
    Text,
    Shape,
    Image,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TargetRef {
    pub kind: TargetKind,
    pub id: Uuid,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Anchor {
    pub side: String,
    pub offset: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Endpoint {
    Free {
        point: Point,
    },
    Bound {
        target: TargetRef,
        anchor: Anchor,
        fallback: Point,
    },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectStyle {
    pub color: String,
    pub width: u32,
    pub fill: String,
    pub opacity: f64,
    pub dash: String,
    pub start: String,
    pub end: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StrokeGeometry {
    pub frame: ObjectFrame,
    pub samples: Vec<[f64; 3]>,
    pub render_version: u32,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ShapeGeometry {
    pub frame: ObjectFrame,
    pub shape: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LineGeometry {
    pub start: Endpoint,
    pub end: Endpoint,
    pub route: String,
    pub z: u64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImageGeometry {
    pub frame: ObjectFrame,
    pub asset_id: Uuid,
    pub alt: String,
    pub lock_aspect: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ObjectGeometry {
    Stroke(StrokeGeometry),
    Shape(ShapeGeometry),
    Line(LineGeometry),
    Image(ImageGeometry),
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObjectDocument {
    pub kind: ObjectKind,
    pub geometry: ObjectGeometry,
    pub style: ObjectStyle,
}
pub type CreateBoardObject = ObjectDocument;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateBoardObject {
    pub geometry: Option<ObjectGeometry>,
    pub style: Option<ObjectStyle>,
}
fn require(ok: bool) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(Failure::invalid("Invalid board object geometry or style"))
    }
}
fn coord(n: f64) -> bool {
    n.is_finite() && n.abs() <= WORLD_LIMIT
}
fn point(p: &Point) -> bool {
    coord(p.x) && coord(p.y)
}
pub fn validate_frame(f: &ObjectFrame) -> Result<()> {
    require(
        coord(f.x)
            && coord(f.y)
            && f.x % 12.0 == 0.0
            && f.y % 12.0 == 0.0
            && [f.w, f.h]
                .iter()
                .all(|v| v.is_finite() && *v >= 12.0 && *v <= 9600.0 && v % 12.0 == 0.0)
            && coord(f.x + f.w)
            && coord(f.y + f.h)
            && f.z < 1 << 53,
    )
}
fn endpoint(e: &Endpoint) -> bool {
    match e {
        Endpoint::Free { point: p } => point(p) && p.x % 12.0 == 0.0 && p.y % 12.0 == 0.0,
        Endpoint::Bound {
            target,
            anchor,
            fallback,
        } => {
            target.id.get_version_num() == 7
                && ["top", "right", "bottom", "left"].contains(&anchor.side.as_str())
                && anchor.offset.is_finite()
                && (0.0..=1.0).contains(&anchor.offset)
                && point(fallback)
        }
    }
}
pub fn validate_object(d: &ObjectDocument) -> Result<()> {
    require(
        serde_json::to_vec(d)
            .map_err(|e| Failure::invalid(e.to_string()))?
            .len()
            <= MAX_DOCUMENT_BYTES,
    )?;
    let colors = [
        "default", "muted", "accent", "red", "amber", "green", "blue",
    ];
    let s = &d.style;
    require(
        colors.contains(&s.color.as_str())
            && (s.fill == "none" || colors.contains(&s.fill.as_str()))
            && [1, 2, 4, 8].contains(&s.width)
            && [0.15, 0.4, 1.0].contains(&s.opacity)
            && ["solid", "dashed"].contains(&s.dash.as_str())
            && ["none", "arrow"].contains(&s.start.as_str())
            && ["none", "arrow"].contains(&s.end.as_str()),
    )?;
    match (&d.kind, &d.geometry) {
        (ObjectKind::Stroke, ObjectGeometry::Stroke(g)) => {
            validate_frame(&g.frame)?;
            require(
                g.render_version == 1
                    && !g.samples.is_empty()
                    && g.samples.len() <= MAX_SAMPLES
                    && g.samples
                        .iter()
                        .flatten()
                        .all(|n| n.is_finite() && (0.0..=1.0).contains(n)),
            )?;
        }
        (ObjectKind::Shape, ObjectGeometry::Shape(g)) => {
            validate_frame(&g.frame)?;
            require(["rectangle", "ellipse", "diamond"].contains(&g.shape.as_str()))?;
        }
        (ObjectKind::Arrow | ObjectKind::Connector, ObjectGeometry::Line(g)) => {
            require(
                endpoint(&g.start)
                    && endpoint(&g.end)
                    && g.z < 1 << 53
                    && ["straight", "elbow"].contains(&g.route.as_str()),
            )?;
            if d.kind == ObjectKind::Arrow {
                require(
                    matches!(g.start, Endpoint::Free { .. })
                        && matches!(g.end, Endpoint::Free { .. }),
                )?;
            }
            if let (Endpoint::Bound { target: a, .. }, Endpoint::Bound { target: b, .. }) =
                (&g.start, &g.end)
            {
                require(a != b)?;
            }
        }
        (ObjectKind::Image, ObjectGeometry::Image(g)) => {
            validate_frame(&g.frame)?;
            require(
                g.asset_id.get_version_num() == 7 && g.alt.len() <= 2048 && !g.alt.contains('\0'),
            )?;
        }
        _ => return require(false),
    }
    Ok(())
}
