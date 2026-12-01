use beeteam::dto::board_objects::{validate_object, ObjectDocument};
use serde_json::{json, Value};
fn shape() -> Value {
    json!({"kind":"shape","geometry":{"frame":{"x":0,"y":0,"w":120,"h":120,"z":1},"shape":"rectangle"},"style":{"color":"default","width":2,"fill":"none","opacity":1,"dash":"solid","start":"none","end":"none"}})
}
fn valid(v: Value) -> bool {
    serde_json::from_value::<ObjectDocument>(v).is_ok_and(|d| validate_object(&d).is_ok())
}
#[test]
fn rejects_invalid_geometry_and_cross_kind_fields() {
    assert!(valid(shape()));
    for (field, value) in [("x", 1000000), ("w", 11)] {
        let mut v = shape();
        v["geometry"]["frame"][field] = json!(value);
        assert!(!valid(v));
    }
    let mut v = shape();
    v["geometry"]["html"] = json!("<script>");
    assert!(!valid(v));
    let mut v = shape();
    v["kind"] = json!("stroke");
    v["geometry"].as_object_mut().unwrap().remove("shape");
    v["geometry"]["renderVersion"] = json!(1);
    v["geometry"]["samples"] = json!(vec![[0.5, 0.5, 0.5]; 8192]);
    assert!(valid(v.clone()));
    v["geometry"]["samples"] = json!(vec![[0.5, 0.5, 0.5]; 8193]);
    assert!(!valid(v));
    let mut v = shape();
    v["kind"] = json!("connector");
    v["geometry"] = json!({"start":{"kind":"bound","target":{"kind":"connector","id":uuid::Uuid::now_v7()},"anchor":{"side":"top","offset":1.1},"fallback":{"x":0,"y":0}},"end":{"kind":"free","point":{"x":120,"y":120}},"route":"straight","z":0});
    assert!(!valid(v));
}
