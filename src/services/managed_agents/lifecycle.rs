//! Lifecycle policy independent of HTTP/MCP and concrete storage drivers.
use super::*;
use crate::dto::conversation_lifecycle::{ArchivedConversationQuery, ConversationLifecycleAction};

pub(super) fn writable(records: &Records, id: Uuid) -> Result<()> {
    if records
        .get("managed_conversations", id)?
        .archived_at
        .is_some()
    {
        return Err(Failure::new(
            "conversation_archived",
            "Restore this conversation before changing it",
        ));
    }
    Ok(())
}

pub(super) fn apply(
    records: &mut Records,
    id: Uuid,
    action: ConversationLifecycleAction,
) -> Result<Value> {
    let row = records.get("managed_conversations", id)?;
    if row.data["canonical"] == true {
        return Err(Failure::new(
            "conversation_protected",
            "Task conversation history is protected",
        ));
    }
    if action == ConversationLifecycleAction::Delete && row.archived_at.is_none() {
        return Err(Failure::new(
            "conversation_not_archived",
            "Archive the conversation before removing it",
        ));
    }
    if (action == ConversationLifecycleAction::Archive && row.archived_at.is_some())
        || (action == ConversationLifecycleAction::Restore && row.archived_at.is_none())
    {
        return Ok(public(row));
    }
    if action != ConversationLifecycleAction::Restore {
        let requests: Vec<_> = records
            .list("managed_requests")
            .into_iter()
            .filter(|r| r.reference("conversationId") == Some(id))
            .collect();
        if requests.iter().any(|r| !terminal(&r.data["state"]))
            || records.list("managed_approvals").iter().any(|a| {
                a.data["state"] == "pending"
                    && requests
                        .iter()
                        .any(|r| a.reference("requestId") == Some(r.id))
            })
        {
            return Err(Failure::new(
                "conversation_busy",
                "Finish or reconcile the conversation's pending work first",
            ));
        }
    }
    let row = records.get_mut("managed_conversations", id)?;
    row.touch();
    match action {
        ConversationLifecycleAction::Archive => row.archived_at = Some(row.updated_at),
        ConversationLifecycleAction::Restore => row.archived_at = None,
        ConversationLifecycleAction::Delete => {
            row.deleted_at = Some(row.updated_at);
            return Ok(json!({"id":id,"version":row.version,"deletedAt":row.deleted_at}));
        }
    }
    Ok(public(row))
}

impl ManagedAgentService {
    pub async fn archived_conversations(
        &self,
        raw: &std::collections::BTreeMap<String, String>,
    ) -> Result<Value> {
        let q = ArchivedConversationQuery::parse(raw)?;
        let mut c = command("archived-conversations");
        c.query.insert("limit".into(), json!(q.limit));
        if let Some((time, id)) = q.after {
            c.query.insert(
                "afterTime".into(),
                json!(time.to_rfc3339_opts(chrono::SecondsFormat::Nanos, true)),
            );
            c.query.insert("afterId".into(), json!(id));
        }
        let u = self.store.read(&c).await?;
        let mut rows = u.records.list("managed_conversations");
        rows.sort_by_key(|r| std::cmp::Reverse((r.archived_at, r.id)));
        let more = rows.len() > q.limit;
        rows.truncate(q.limit);
        let next = if more {
            rows.last()
                .map(|r| ArchivedConversationQuery::cursor(r.archived_at.unwrap(), r.id))
        } else {
            None
        };
        let result =
            json!({"items":rows.iter().map(|r|public(r)).collect::<Vec<_>>(),"nextCursor":next});
        u.rollback().await?;
        Ok(result)
    }
}
