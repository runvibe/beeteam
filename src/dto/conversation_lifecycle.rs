//! Contracts for conversation lifecycle and its independent archive cursor.
use crate::dto::backend::{Failure, Result};
use chrono::{DateTime, Utc};
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ConversationLifecycleAction {
    Archive,
    Restore,
    Delete,
}

pub struct ArchivedConversationQuery {
    pub limit: usize,
    pub after: Option<(DateTime<Utc>, Uuid)>,
}
impl ArchivedConversationQuery {
    pub fn parse(raw: &BTreeMap<String, String>) -> Result<Self> {
        if raw
            .keys()
            .any(|k| !matches!(k.as_str(), "limit" | "cursor"))
        {
            return Err(Failure::invalid("Unknown archive query parameter"));
        }
        let limit = raw
            .get("limit")
            .map(|s| {
                s.parse::<usize>()
                    .ok()
                    .filter(|n| (1..=100).contains(n))
                    .ok_or_else(|| Failure::invalid("limit must be 1..100"))
            })
            .transpose()?
            .unwrap_or(50);
        let after = raw
            .get("cursor")
            .map(|s| {
                let (time, id) = s
                    .strip_prefix("archived:v1:")
                    .and_then(|s| s.rsplit_once('_'))
                    .ok_or_else(|| Failure::invalid("Invalid archive cursor"))?;
                let time = DateTime::parse_from_rfc3339(time)
                    .map_err(|_| Failure::invalid("Invalid archive date"))?
                    .with_timezone(&Utc);
                Ok::<_, Failure>((time, crate::dto::backend::parse_id(id)?))
            })
            .transpose()?;
        Ok(Self { limit, after })
    }
    pub fn cursor(time: DateTime<Utc>, id: Uuid) -> String {
        format!(
            "archived:v1:{}_{id}",
            time.to_rfc3339_opts(chrono::SecondsFormat::Nanos, true)
        )
    }
}
