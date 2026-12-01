use beeteam::services::board_image_processing::normalize_board_image;
use image::{DynamicImage, ImageFormat};
use std::io::Cursor;
mod support;
use axum::{body::Body, http::Request, Router};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use support::*;
use tower::ServiceExt;
async fn upload(app: &Router, path: &str, key: uuid::Uuid) -> (u16, Value) {
    let fields = json!({"frame":{"x":0,"y":0,"w":120,"h":120,"z":0},"style":{"color":"default","width":2,"fill":"none","opacity":1,"dash":"solid","start":"none","end":"none"},"alt":"image","lockAspect":true});
    let mut body = Vec::new();
    for (name, value) in fields.as_object().unwrap() {
        body.extend_from_slice(
            format!(
                "--bee\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{}\r\n",
                value
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| value.to_string())
            )
            .as_bytes(),
        );
    }
    body.extend_from_slice(b"--bee\r\nContent-Disposition: form-data; name=\"file\"; filename=\"image.png\"\r\nContent-Type: image/png\r\n\r\n");
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(8, 4)
        .write_to(&mut bytes, ImageFormat::Png)
        .unwrap();
    body.extend_from_slice(bytes.get_ref());
    body.extend_from_slice(b"\r\n--bee--\r\n");
    let r = app
        .clone()
        .oneshot(
            Request::post(path)
                .header("content-type", "multipart/form-data; boundary=bee")
                .header("X-Actor-Kind", "human")
                .header("Idempotency-Key", key.to_string())
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = r.status().as_u16();
    (
        status,
        serde_json::from_slice(&r.into_body().collect().await.unwrap().to_bytes()).unwrap(),
    )
}
#[tokio::test]
async fn lost_upload_response_replays_one_object_and_asset() {
    let app = app().await;
    let a = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Image QA"}),
        None,
    )
    .await;
    let t = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Image QA","leaderId":id(&a),"coordinationContext":manual()}),
        None,
    )
    .await;
    let b = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Image QA","teamId":id(&t)}),
        None,
    )
    .await;
    let path = format!("/api/v2/boards/{}/object-images", id(&b));
    let key = uuid::Uuid::now_v7();
    let first = upload(&app, &path, key).await;
    assert_eq!(first.0, 201, "{first:?}");
    assert_eq!(upload(&app, &path, key).await, first);
    assert!(first.1["asset"].get("contentId").is_none());
    let object = &first.1["object"];
    ok(
        &app,
        "DELETE",
        &format!("/api/v2/board-objects/{}", id(object)),
        json!({}),
        Some(1),
    )
    .await;
    for field in ["contentPath", "thumbnailPath"] {
        let r = app
            .clone()
            .oneshot(
                Request::get(first.1["asset"][field].as_str().unwrap())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["x-content-type-options"], "nosniff");
        assert!(r
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .starts_with(b"\x89PNG"));
    }
    let restored = ok(
        &app,
        "POST",
        &format!("/api/v2/board-objects/{}/restore", id(object)),
        json!({}),
        Some(2),
    )
    .await;
    assert_eq!(restored["geometry"]["assetId"], first.1["asset"]["id"]);
}
#[test]
fn normalizes_raster_and_rejects_invalid_or_oversized_images() {
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::new_rgba8(8, 4)
        .write_to(&mut bytes, ImageFormat::Png)
        .unwrap();
    let result = normalize_board_image(bytes.get_ref(), "image/png").unwrap();
    assert_eq!((result.width, result.height), (8, 4));
    assert_eq!(
        image::guess_format(&result.canonical).unwrap(),
        ImageFormat::Png
    );
    assert!(normalize_board_image(bytes.get_ref(), "image/jpeg").is_err());
    assert!(normalize_board_image(b"<svg/>", "image/svg+xml").is_err());
    assert!(normalize_board_image(&vec![0; 10 * 1024 * 1024 + 1], "image/png").is_err());
    let mut wide = Cursor::new(Vec::new());
    DynamicImage::new_rgb8(8193, 1)
        .write_to(&mut wide, ImageFormat::Png)
        .unwrap();
    assert!(normalize_board_image(wide.get_ref(), "image/png").is_err());
}
