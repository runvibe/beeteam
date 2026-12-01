//! Pure bounded raster normalization. No storage or transport access.
use crate::dto::{
    backend::{Failure, Result},
    board_assets::{MAX_IMAGE_OUTPUT, MAX_IMAGE_UPLOAD},
};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;
pub struct NormalizedImage {
    pub canonical: Vec<u8>,
    pub thumbnail: Vec<u8>,
    pub width: u32,
    pub height: u32,
}
fn invalid() -> Failure {
    Failure::new(
        "unsupported_media",
        "Expected a static PNG, JPEG or WebP within image limits",
    )
}
fn animated(bytes: &[u8], format: ImageFormat) -> bool {
    let mut at = if format == ImageFormat::Png {
        8
    } else if format == ImageFormat::WebP {
        12
    } else {
        return false;
    };
    while at + 8 <= bytes.len() {
        let (len, kind) = if format == ImageFormat::Png {
            (
                u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize,
                &bytes[at + 4..at + 8],
            )
        } else {
            (
                u32::from_le_bytes(bytes[at + 4..at + 8].try_into().unwrap()) as usize,
                &bytes[at..at + 4],
            )
        };
        if kind == b"acTL" || kind == b"ANIM" || kind == b"ANMF" {
            return true;
        }
        if kind == b"VP8X" && bytes.get(at + 8).is_some_and(|b| b & 2 != 0) {
            return true;
        }
        let step = 8usize
            .saturating_add(len)
            .saturating_add(if format == ImageFormat::Png {
                4
            } else {
                len % 2
            });
        match at.checked_add(step) {
            Some(next) if next > at && next <= bytes.len() => at = next,
            _ => break,
        }
    }
    false
}
fn png(image: &DynamicImage) -> Result<Vec<u8>> {
    let mut output = Cursor::new(Vec::new());
    image
        .write_to(&mut output, ImageFormat::Png)
        .map_err(|_| invalid())?;
    if output.get_ref().len() > MAX_IMAGE_OUTPUT {
        return Err(Failure::new(
            "payload_too_large",
            "Normalized image exceeds limit",
        ));
    }
    Ok(output.into_inner())
}
pub fn normalize_board_image(bytes: &[u8], media_type: &str) -> Result<NormalizedImage> {
    if bytes.len() > MAX_IMAGE_UPLOAD {
        return Err(Failure::new("payload_too_large", "Image exceeds 10 MiB"));
    }
    let format = image::guess_format(bytes).map_err(|_| invalid())?;
    let expected = match format {
        ImageFormat::Png => "image/png",
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::WebP => "image/webp",
        _ => return Err(invalid()),
    };
    if expected != media_type || animated(bytes, format) {
        return Err(invalid());
    }
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid())?;
    let (w, h) = decoder.dimensions();
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 16_000_000 {
        return Err(invalid());
    }
    let orientation = decoder.orientation().map_err(|_| invalid())?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    image.apply_orientation(orientation);
    Ok(NormalizedImage {
        width: image.width(),
        height: image.height(),
        canonical: png(&image)?,
        thumbnail: png(&image.thumbnail(512, 512))?,
    })
}
