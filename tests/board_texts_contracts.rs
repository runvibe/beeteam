use beeteam::dto::board_texts::{validate_text, TextFrame, TextStyle};
use serde_json::json;
#[test]
fn validates_unicode_frame_and_style() {
    let style: TextStyle = serde_json::from_value(
        json!({"fontSize":20,"fontWeight":400,"align":"left","color":"default"}),
    )
    .unwrap();
    let frame: TextFrame =
        serde_json::from_value(json!({"x":-12,"y":0,"w":336,"h":144,"z":1})).unwrap();
    assert!(validate_text(&"😀".repeat(16384), &style, &frame, true).is_ok());
    assert!(validate_text(&format!("{}x", "😀".repeat(16384)), &style, &frame, true).is_err());
    assert!(validate_text("a\0b", &style, &frame, false).is_err());
    assert!(validate_text("  ", &style, &frame, true).is_err());
    assert!(validate_text("", &style, &frame, false).is_ok());
    for x in [1.0, f64::NAN, 1_000_000.0] {
        let mut f = frame.clone();
        f.x = x;
        assert!(validate_text("x", &style, &f, false).is_err());
    }
    assert!(serde_json::from_value::<TextStyle>(
        json!({"fontSize":20,"fontWeight":400,"align":"left","color":"default","html":"x"})
    )
    .is_err());
}
