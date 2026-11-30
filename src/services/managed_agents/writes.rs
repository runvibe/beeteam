use super::*;
impl ManagedAgentService {
    pub async fn write(&self, mut c: Command, origin: &str) -> Result<Value> {
        let lifecycle_action = matches!(
            c.operation.as_str(),
            "managed:archive-conversation"
                | "managed:restore-conversation"
                | "managed:delete-conversation"
        );
        if !lifecycle_action {
            self.recover().await?;
        }
        let key = c
            .idempotency_key
            .ok_or_else(|| Failure::new("version_required", "Idempotency-Key required"))?;
        // Canonicalize nullable references before comparing durable replay bodies.
        let mut requested_mode = None;
        if c.operation == "managed:send" {
            let b: SendAgentRequest = serde_json::from_value(c.body.clone())
                .map_err(|e| Failure::invalid(e.to_string()))?;
            b.validate()?;
            requested_mode = b.access_mode;
            c.body = serde_json::to_value(b).unwrap();
        }
        if c.operation == "managed:update-conversation" {
            let b: PatchConversation = serde_json::from_value(c.body.clone())
                .map_err(|e| Failure::invalid(e.to_string()))?;
            b.validate()?;
            c.body = serde_json::to_value(b).unwrap();
        }
        let op = format!(
            "{}:{}",
            c.operation,
            serde_json::to_string(&c.params).unwrap()
        );
        // Historical hashes collapsed omitted and explicit standard. Preserve them for replay,
        // then compare the durable selection marker on newly accepted requests.
        let mut hash_body = c.body.clone();
        if c.operation == "managed:send"
            && requested_mode == Some(crate::dto::access_mode::AccessMode::Standard)
        {
            hash_body.as_object_mut().unwrap().remove("accessMode");
        }
        let hash =
            serde_json::to_string(&json!({"body":hash_body,"version":c.expected_version})).unwrap();
        let activity = if lifecycle_action {
            Some(self.activity.lock(c.id("conversationId")?).await)
        } else {
            None
        };
        let mut u = self.store.begin().await?;
        if let Some(out) = u.replay("managed-local", &op, key, &hash).await? {
            if c.operation == "managed:send" {
                if let Some(id) = out.data["id"]
                    .as_str()
                    .and_then(|id| Uuid::parse_str(id).ok())
                {
                    if let Ok(row) = u.records.get("managed_requests", id) {
                        if row.data.get("accessModeSelectionVersion").is_some()
                            && crate::dto::access_mode::AccessMode::from_record(
                                row.data.get("accessMode"),
                            )
                            .map_err(|_| Failure::invalid("Invalid stored access mode"))?
                                != requested_mode
                        {
                            return Err(Failure::new(
                                "idempotency_conflict",
                                "Idempotency key was already used",
                            ));
                        }
                    }
                }
            }
            u.rollback().await?;
            return Ok(out.data);
        }
        // Check retained children only after replay lookup: old response snapshots remain valid.
        if let Some(id) = c.params.get("requestId") {
            let request = u
                .records
                .get("managed_requests", crate::dto::backend::parse_id(id)?)?;
            lifecycle::writable(
                &u.records,
                request
                    .reference("conversationId")
                    .ok_or_else(Failure::missing)?,
            )?;
        }
        if let Some(id) = c.params.get("approvalId") {
            let approval = u
                .records
                .get("managed_approvals", crate::dto::backend::parse_id(id)?)?;
            let request = u.records.get(
                "managed_requests",
                approval
                    .reference("requestId")
                    .ok_or_else(Failure::missing)?,
            )?;
            lifecycle::writable(
                &u.records,
                request
                    .reference("conversationId")
                    .ok_or_else(Failure::missing)?,
            )?;
        }
        let mut control = None;
        let (data, agent) = match c.operation.as_str() {
            "managed:archive-conversation"
            | "managed:restore-conversation"
            | "managed:delete-conversation" => {
                use crate::dto::conversation_lifecycle::ConversationLifecycleAction::*;
                if !c.body.is_null() {
                    return Err(Failure::invalid("No body accepted"));
                }
                let id = c.id("conversationId")?;
                let row = u.records.get("managed_conversations", id)?;
                check_version(row, &c)?;
                let agent = row.reference("agentId").ok_or_else(Failure::missing)?;
                if c.operation != "managed:restore-conversation"
                    && activity.as_ref().is_some_and(|n| **n > 0)
                {
                    return Err(Failure::new(
                        "conversation_busy",
                        "End the active voice call first",
                    ));
                }
                let action = match c.operation.as_str() {
                    "managed:archive-conversation" => Archive,
                    "managed:restore-conversation" => Restore,
                    _ => Delete,
                };
                (lifecycle::apply(&mut u.records, id, action)?, agent)
            }
            "managed:configure" => {
                let id = c.id("agentId")?;
                let a = u.records.get("agents", id)?;
                check_version(a, &c)?;
                let config: ExecutionConfiguration = serde_json::from_value(c.body.clone())
                    .map_err(|e| Failure::invalid(e.to_string()))?;
                config.validate()?;
                if a.archived_at.is_some() {
                    return Err(Failure::invalid("Agent is archived"));
                }
                if a.data["managedConfiguration"] != c.body {
                    if u.records
                        .list("managed_requests")
                        .iter()
                        .any(|r| r.reference("agentId") == Some(id) && !terminal(&r.data["state"]))
                    {
                        return Err(Failure::new("configuration_busy", "Agent has pending work"));
                    }
                    if u.records.list("session_deliveries").iter().any(|d| {
                        d.reference("targetAgentId") == Some(id)
                            && matches!(
                                d.data["state"].as_str(),
                                Some("pending" | "dispatching" | "acknowledged" | "uncertain")
                            )
                    }) {
                        return Err(Failure::new(
                            "configuration_busy",
                            "Legacy deliveries must drain before configuration",
                        ));
                    }
                    // Old owned work must drain before the new generation can take over.
                    if u.records.list("leader_chat_turns").iter().any(|r| {
                        !crate::dto::leader_chat::terminal(r.data["status"].as_str().unwrap_or(""))
                            && u.records
                                .get(
                                    "agent_session_bindings",
                                    r.reference("bindingId").unwrap_or_default(),
                                )
                                .is_ok_and(|b| b.reference("agentId") == Some(id))
                    }) {
                        return Err(Failure::new(
                            "configuration_busy",
                            "Legacy work must finish or be reconciled first",
                        ));
                    }
                    let provider = self.provider.as_ref().ok_or_else(|| {
                        Failure::new(
                            "provider_unavailable",
                            "Configure the local Codex runtime first",
                        )
                    })?;
                    let project_root = provider
                        .default_workspace(id)
                        .map_err(|e| Failure::new(e.code, e.message))?;
                    provider
                        .validate(
                            &project_root,
                            &serde_json::to_value(config.tool_profile).unwrap(),
                        )
                        .map_err(|e| Failure::new(e.code, e.message))?;
                    let a = u.records.get_mut("agents", id)?;
                    a.data["managedConfiguration"] = c.body.clone();
                    a.touch();
                    a.data["managedGeneration"] = json!(a.version);
                    a.data["managedInstallation"] = json!(self.installation);
                    let ids: Vec<_> = u
                        .records
                        .list("managed_conversations")
                        .iter()
                        .filter(|r| r.reference("agentId") == Some(id))
                        .map(|r| r.id)
                        .collect();
                    for cid in ids {
                        let row = u.records.get_mut("managed_conversations", cid)?;
                        row.data["readOnly"] = json!(true);
                        row.touch();
                    }
                }
                (configuration(&u.records, id)?, id)
            }
            "managed:send" => {
                let id = c.id("agentId")?;
                let b: SendAgentRequest = serde_json::from_value(c.body.clone()).unwrap();
                if u.records
                    .list("managed_requests")
                    .iter()
                    .filter(|r| r.reference("agentId") == Some(id) && !terminal(&r.data["state"]))
                    .count()
                    >= 32
                {
                    return Err(Failure::new("queue_full", "Agent queue is full"));
                }
                let conversation =
                    prepare_conversation::prepare(&mut u.records, id, &b, &self.installation)?;
                let generation = conversation.data["configurationVersion"].clone();
                let mut row = Record::new(
                    "managed_requests",
                    json!({"agentId":id,"conversationId":conversation.id,"taskId":conversation.data["taskId"],"configurationVersion":generation,"state":"queued","origin":{"transport":origin,"label":null},"error":null,"content":b.content,"providerTurn":null,"accessModeSelectionVersion":1}),
                );
                if let Some(mode) = b.access_mode {
                    row.data["accessMode"] = json!(mode);
                }
                u.records.insert(Record::new("managed_messages",json!({"conversationId":conversation.id,"requestId":row.id,"role":"requester","content":b.content})));
                u.records.insert(row.clone());
                event(&mut u.records, row.id)?;
                (public(&row), id)
            }
            "managed:cancel" => {
                let id = c.id("requestId")?;
                let r = u.records.get("managed_requests", id)?.clone();
                check_version(&r, &c)?;
                if r.data["state"] == "queued" {
                    transition(&mut u.records, id, "cancelled", Value::Null)?;
                } else if !terminal(&r.data["state"]) {
                    let row = u.records.get_mut("managed_requests", id)?;
                    row.data["cancelRequested"] = json!(true);
                    row.touch();
                    event(&mut u.records, id)?;
                    control = Some((id, Control::Cancel));
                }
                (
                    public(u.records.get("managed_requests", id)?),
                    r.reference("agentId").unwrap(),
                )
            }
            "managed:decision" => {
                let id = c.id("approvalId")?;
                let r = u.records.get("managed_approvals", id)?.clone();
                check_version(&r, &c)?;
                if r.data["state"] != "pending" {
                    return Err(Failure::new(
                        "approval_expired",
                        "Approval is no longer pending",
                    ));
                }
                if c.body.as_object().is_none_or(|o| {
                    o.keys()
                        .any(|key| key != "decision" && key != "expectedTeamId")
                }) || !matches!(c.body["decision"].as_str(), Some("accept" | "decline"))
                {
                    return Err(Failure::invalid("Choose accept or decline"));
                }
                if let Some(value) = c.body.get("expectedTeamId") {
                    let team_text = value
                        .as_str()
                        .ok_or_else(|| Failure::invalid("expectedTeamId must be a UUIDv7"))?;
                    let team_id = crate::dto::backend::parse_id(team_text)?;
                    if !team_text.eq_ignore_ascii_case(&team_id.hyphenated().to_string()) {
                        return Err(Failure::invalid(
                            "expectedTeamId must use canonical UUID form",
                        ));
                    }
                    let agent_id = r.reference("agentId").ok_or_else(Failure::missing)?;
                    let is_worker = u.records.get("teams", team_id).is_ok_and(|team| {
                        team.reference("leaderId") != Some(agent_id)
                            && u.records.list("memberships").iter().any(|membership| {
                                membership.reference("agentId") == Some(agent_id)
                                    && membership.reference("teamId") == Some(team_id)
                            })
                    });
                    if !is_worker {
                        return Err(Failure::new(
                            "approval_team_mismatch",
                            "Approval agent is no longer a worker of the expected team",
                        ));
                    }
                }
                let rid = r.reference("requestId").unwrap();
                if !self
                    .controls
                    .lock()
                    .await
                    .get(&rid)
                    .is_some_and(|tx| !tx.is_closed())
                {
                    return Err(Failure::new(
                        "outcome_unknown",
                        "Original provider operation is no longer connected",
                    ));
                }
                let a = u.records.get_mut("managed_approvals", id)?;
                a.data["state"] = json!(if c.body["decision"] == "accept" {
                    "accepted"
                } else {
                    "declined"
                });
                a.touch();
                let result = public(a);
                if c.body["decision"] == "decline" {
                    u.records.get_mut("managed_requests", rid)?.data["declined"] = json!(true);
                }
                transition(&mut u.records, rid, "running", Value::Null)?;
                control = Some((
                    rid,
                    Control::Decision {
                        approval_id: id,
                        accept: c.body["decision"] == "accept",
                    },
                ));
                (result, r.reference("agentId").unwrap())
            }
            "managed:update-conversation" => {
                let id = c.id("conversationId")?;
                lifecycle::writable(&u.records, id)?;
                let row = u.records.get("managed_conversations", id)?;
                check_version(row, &c)?;
                let patch: PatchConversation = serde_json::from_value(c.body.clone())
                    .map_err(|e| Failure::invalid(e.to_string()))?;
                patch.validate()?;
                let agent = row.reference("agentId").ok_or_else(Failure::missing)?;
                if let Some(Some(board)) = patch.board_id {
                    let team = row
                        .reference("teamId")
                        .ok_or_else(|| Failure::invalid("Only team sessions accept a board"))?;
                    sessions::team_board(&u.records, team, board)?;
                }
                let row = u.records.get_mut("managed_conversations", id)?;
                if let Some(title) = patch.title {
                    row.data["title"] = json!(title);
                }
                if let Some(board) = patch.board_id {
                    row.data["boardId"] = json!(board);
                }
                row.touch();
                (public(row), agent)
            }
            _ => return Err(Failure::invalid("Unknown managed mutation")),
        };
        u.save_replay(
            "managed-local",
            &op,
            key,
            &hash,
            &Outcome::data(data.clone()),
        )
        .await?;
        u.commit().await?;
        if let Some((id, control)) = control {
            if let Some(tx) = self.controls.lock().await.get(&id).cloned() {
                let _ = tx.send(control).await;
            }
        }
        if !lifecycle_action {
            self.schedule(agent);
        }
        Ok(data)
    }
}
