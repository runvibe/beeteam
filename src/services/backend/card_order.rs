//! Board ordering is independent of task hierarchy and legacy per-kind positions.
use super::*;

fn visible(records: &Records, row: &Record) -> bool {
    row.archived_at.is_none()
        && (row.table != "tasks" || hierarchy::writable(records, row.id, false).is_ok())
}

/// Allocate a shared rank before either card kind, or append to the entire column.
/// Internal rank normalization preserves peer versions: it does not change their
/// relative order or any public field. The caller versions the moved card.
pub(super) fn place(
    records: &mut Records,
    table: &'static str,
    id: Uuid,
    board: Uuid,
    status: Uuid,
    before: Option<Uuid>,
) -> Result<()> {
    let mut cards = ["notes", "tasks"]
        .into_iter()
        .flat_map(|kind| records.list(kind))
        .filter(|row| {
            row.id != id
                && row.reference("boardId") == Some(board)
                && row.reference("statusId") == Some(status)
                && visible(records, row)
        })
        .map(|row| {
            let rank = row.data["boardPosition"]
                .as_str()
                .filter(|s| s.len() == 20 && s.bytes().all(|b| b.is_ascii_digit()))
                .map(str::to_owned);
            let legacy = row.data["position"]
                .as_str()
                .unwrap_or("0")
                .parse::<i128>()
                .unwrap_or(0);
            (
                rank,
                u8::from(row.table == "tasks"),
                if row.table == "notes" {
                    row.data["position"].as_str().unwrap_or("").to_owned()
                } else {
                    String::new()
                },
                legacy,
                row.id,
                row.table,
            )
        })
        .collect::<Vec<_>>();
    cards.sort_by_key(|(rank, category, note, legacy, id, _)| {
        (
            rank.is_none(),
            rank.clone(),
            *category,
            note.clone(),
            *legacy,
            *id,
        )
    });
    let index = match before {
        Some(anchor) => cards
            .iter()
            .position(|card| card.4 == anchor)
            .ok_or_else(|| {
                Failure::invalid(
                    "Anchor must be another visible active card in the destination column",
                )
            })?,
        None => cards.len(),
    };
    const STEP: u64 = 1024;
    if cards.iter().any(|card| {
        card.0
            .as_deref()
            .and_then(|s| s.parse::<u64>().ok())
            .is_none()
    }) {
        for (ordinal, card) in cards.iter_mut().enumerate() {
            let rank = (ordinal as u64 + 1) * STEP;
            records.get_mut(card.5, card.4)?.data["boardPosition"] = json!(format!("{rank:020}"));
            card.0 = Some(format!("{rank:020}"));
        }
    }
    let lower = index
        .checked_sub(1)
        .map_or(0, |i| cards[i].0.as_ref().unwrap().parse::<u64>().unwrap());
    let upper = cards
        .get(index)
        .and_then(|card| card.0.as_ref().and_then(|s| s.parse::<u64>().ok()));
    let rank = match upper {
        Some(upper) if upper.saturating_sub(lower) > 1 => Some(lower + (upper - lower) / 2),
        None => lower.checked_add(STEP),
        _ => None,
    };
    let rank = rank.unwrap_or_else(|| {
        for (ordinal, card) in cards.iter().enumerate() {
            let rank = (ordinal as u64 + 1 + u64::from(ordinal >= index)) * STEP;
            records.get_mut(card.5, card.4).unwrap().data["boardPosition"] =
                json!(format!("{rank:020}"));
        }
        (index as u64 + 1) * STEP
    });
    records.get_mut(table, id)?.data["boardPosition"] = json!(format!("{rank:020}"));
    Ok(())
}

pub(super) fn anchor(body: &Value, legacy: &str) -> Result<Option<Uuid>> {
    if body.get("beforeCardId").is_some() && body.get(legacy).is_some() {
        return Err(Failure::invalid(
            "Use beforeCardId or the legacy anchor, not both",
        ));
    }
    body.get("beforeCardId")
        .or_else(|| body.get(legacy))
        .filter(|value| !value.is_null())
        .map(value_id)
        .transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_legacy_order_without_changing_peer_versions_or_public_positions() {
        let mut records = Records::default();
        let board = records.insert(Record::new("boards", json!({})));
        let status = Uuid::now_v7();
        let mut add = |table, position: &str, rank: Value| {
            records.insert(Record::new(table, json!({"boardId":board,"statusId":status,"parentId":null,"position":position,"boardPosition":rank})))
        };
        let task10 = add("tasks", "10", Value::Null);
        let task2 = add("tasks", "2", json!(12345678901234567890u64));
        let note2 = add("notes", "2", json!("bad"));
        let note10 = add("notes", "10", Value::Null);
        let moving = add("notes", "zz", Value::Null);
        place(&mut records, "notes", moving, board, status, None).unwrap();
        let mut rows = records.list("notes");
        rows.extend(records.list("tasks"));
        rows.sort_by_key(|r| r.data["boardPosition"].as_str().unwrap().to_owned());
        assert_eq!(
            rows.iter().map(|r| r.id).collect::<Vec<_>>(),
            vec![note10, note2, task2, task10, moving]
        );
        for row in rows {
            assert_eq!(row.version, 1);
        }
        assert_eq!(records.get("notes", note10).unwrap().data["position"], "10");
        assert_eq!(records.get("tasks", task2).unwrap().data["position"], "2");
    }
}
