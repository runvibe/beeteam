use super::*;
use crate::dto::{
    board_assets::CreateBoardImage,
    board_objects::{ImageGeometry, ObjectDocument, ObjectGeometry, ObjectKind},
};
use crate::services::board_image_processing::NormalizedImage;
pub(super) fn public(row: &Record) -> Value {
    let mut v = row.value();
    for key in ["contentId", "thumbnailContentId"] {
        v.as_object_mut().unwrap().remove(key);
    }
    v
}
pub(super) async fn create(
    unit: &mut UnitOfWork,
    c: &Command,
    image: NormalizedImage,
) -> Result<Outcome> {
    let board = c.id("boardId")?;
    active(&unit.records, "boards", board)?;
    let input: CreateBoardImage =
        serde_json::from_value(c.body.clone()).map_err(|e| Failure::invalid(e.to_string()))?;
    let upload = c
        .upload
        .as_ref()
        .ok_or_else(|| Failure::invalid("Image file required"))?;
    let hash = Sha256::digest(&image.canonical).iter().map(|b|format!("{b:02x}")).collect::<String>();
    let content = unit.put_file(&image.canonical).await?;
    let thumb = unit.put_file(&image.thumbnail).await?;
    let name = upload
        .name
        .chars()
        .filter(|c| !c.is_control() && *c != '/' && *c != '\\')
        .take(256)
        .collect::<String>();
    let mut asset = Record::new(
        "board_assets",
        json!({"boardId":board,"contentId":content,"thumbnailContentId":thumb,"sha256":hash,"mediaType":"image/png","sizeBytes":image.canonical.len(),"width":image.width,"height":image.height,"originalName":name}),
    );
    asset.data["contentPath"] = json!(format!("/api/v2/board-assets/{}/content", asset.id));
    asset.data["thumbnailPath"] = json!(format!("/api/v2/board-assets/{}/thumbnail", asset.id));
    let document = ObjectDocument {
        kind: ObjectKind::Image,
        geometry: ObjectGeometry::Image(ImageGeometry {
            frame: input.frame,
            asset_id: asset.id,
            alt: input.alt,
            lock_aspect: input.lock_aspect,
        }),
        style: input.style,
    };
    crate::dto::board_objects::validate_object(&document)?;
    let asset_value = public(&asset);
    unit.records.insert(asset);
    let object = board_objects::insert(unit, c, board, document)?;
    let object_id=value_id(&object["id"])?;
    let row=unit.records.rows.get_mut(&("board_objects",object_id)).unwrap();
    row.data["asset"]=asset_value.clone();
    let object=board_objects::public(row);
    Ok(Outcome::data(json!({"object":object,"asset":asset_value})))
}
pub(super) async fn download(unit: &mut UnitOfWork, c: &Command) -> Result<Outcome> {
    let row = unit.records.get("board_assets", c.id("assetId")?)?.clone();
    unit.records
        .get("boards", value_id(&row.data["boardId"])?)?;
    let key = if c.operation == "downloadBoardAssetThumbnail" {
        "thumbnailContentId"
    } else {
        "contentId"
    };
    let bytes = unit.file(value_id(&row.data[key])?).await?;
    let mut result = Outcome::data(public(&row));
    result.file = Some(UploadOutput {
        name: "board-image.png".into(),
        media_type: "image/png".into(),
        bytes,
    });
    Ok(result)
}
