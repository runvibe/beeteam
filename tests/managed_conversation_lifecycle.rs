mod managed_fixture;
mod support;
use managed_fixture::*;
use serde_json::{json, Value};
use support::*;

#[tokio::test]
async fn archive_restore_delete_preserves_history_and_hides_children() {
    let (app, agent, _, provider) = configured().await;
    let sent = request(
        &app,
        "POST",
        &format!("/api/v2/agents/{}/requests", id(&agent)),
        json!({"content":"archive fixture"}),
        None,
    )
    .await;
    assert_eq!(sent.0, 202);
    wait_state(&app, &sent.1, "completed").await;
    let cid = sent.1["conversationId"].as_str().unwrap();
    let path = format!("/api/v2/agent-conversations/{cid}");
    let original = get(&app, &path).await;
    let blocked = request(&app, "DELETE", &path, Value::Null, ver(&original)).await;
    assert_eq!(blocked.0, 409, "{blocked:?}");
    let archived = request(
        &app,
        "POST",
        &format!("{path}/archive"),
        Value::Null,
        ver(&original),
    )
    .await;
    assert_eq!(archived.0, 200, "{archived:?}");
    assert!(archived.1["archivedAt"].is_string());
    let page = get(&app, "/api/v2/archived-agent-conversations").await;
    assert_eq!(page["items"][0]["id"], cid);
    let active = get(
        &app,
        &format!("/api/v2/agents/{}/conversations", id(&agent)),
    )
    .await;
    assert_eq!(active["items"].as_array().unwrap().len(), 0);
    let history = get(&app, &format!("{path}/messages")).await;
    assert!(!history["items"].as_array().unwrap().is_empty());
    let send = request(
        &app,
        "POST",
        &format!("/api/v2/agents/{}/requests", id(&agent)),
        json!({"content":"blocked","conversationId":cid}),
        None,
    )
    .await;
    assert_eq!(send.0, 409, "{send:?}");
    let restored = request(
        &app,
        "POST",
        &format!("{path}/restore"),
        Value::Null,
        ver(&archived.1),
    )
    .await;
    assert_eq!(restored.0, 200, "{restored:?}");
    assert!(restored.1["archivedAt"].is_null());
    let again = request(
        &app,
        "POST",
        &format!("{path}/archive"),
        Value::Null,
        ver(&restored.1),
    )
    .await;
    assert_eq!(again.0, 200);
    let deleted = request(&app, "DELETE", &path, Value::Null, ver(&again.1)).await;
    assert_eq!(deleted.0, 200, "{deleted:?}");
    for url in [
        path.clone(),
        format!("{path}/messages"),
        format!("/api/v2/agent-requests/{}", id(&sent.1)),
    ] {
        let out = request(&app, "GET", &url, Value::Null, None).await;
        assert_eq!(out.0, 404, "{url}: {out:?}");
    }
    assert!(
        get(&app, "/api/v2/archived-agent-conversations").await["items"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let retained_request = get(&app, &format!("/api/v2/agents/{}/requests", id(&agent))).await;
    assert!(retained_request["items"].as_array().unwrap().is_empty());
    let cancel = request(
        &app,
        "POST",
        &format!("/api/v2/agent-requests/{}/cancel", id(&sent.1)),
        Value::Null,
        Some(1),
    )
    .await;
    assert_eq!(cancel.0, 404, "{cancel:?}");
    assert_eq!(provider.2.load(std::sync::atomic::Ordering::SeqCst), 1);
}

async fn mcp(app: &axum::Router, name: &str, args: Value) -> Value {
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use tower::ServiceExt;
    let response=app.clone().oneshot(Request::builder().method("POST").uri("/mcp")
        .header("host","127.0.0.1").header("content-type","application/json")
        .header("accept","application/json, text/event-stream").header("mcp-protocol-version","2025-11-25")
        .body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}).to_string())).unwrap()).await.unwrap();
    serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap()
}

#[tokio::test]
async fn mcp_and_http_share_versions_idempotency_and_archive_pages() {
    let (app, agent, _, _) = configured().await;
    let sent = request(
        &app,
        "POST",
        &format!("/api/v2/agents/{}/requests", id(&agent)),
        json!({"content":"parity"}),
        None,
    )
    .await;
    wait_state(&app, &sent.1, "completed").await;
    let cid = sent.1["conversationId"].as_str().unwrap();
    let path = format!("/api/v2/agent-conversations/{cid}");
    let row = get(&app, &path).await;
    let key = uuid::Uuid::new_v4();
    let args = json!({"params":{"conversationId":cid},"expectedVersion":row["version"],"idempotencyKey":key});
    let result = mcp(&app, "archiveManagedConversation", args.clone()).await;
    assert_eq!(result["result"]["isError"], false, "{result}");
    let archived = &result["result"]["structuredContent"]["data"];
    let replay = request_key(
        &app,
        "POST",
        &format!("{path}/archive"),
        Value::Null,
        ver(&row),
        key,
    )
    .await;
    assert_eq!(replay.1, *archived, "{replay:?}");
    let stale = request(
        &app,
        "POST",
        &format!("{path}/restore"),
        Value::Null,
        ver(&row),
    )
    .await;
    assert_eq!(stale.0, 412);
    let noop = request(
        &app,
        "POST",
        &format!("{path}/archive"),
        Value::Null,
        ver(archived),
    )
    .await;
    assert_eq!(noop.1, *archived);
    let listed = mcp(
        &app,
        "listArchivedManagedConversations",
        json!({"query":{"limit":1}}),
    )
    .await;
    assert_eq!(
        listed["result"]["structuredContent"]["data"],
        get(&app, "/api/v2/archived-agent-conversations?limit=1").await
    );
    let deleted = request(&app, "DELETE", &path, Value::Null, ver(archived)).await;
    assert_eq!(deleted.0, 200);
    assert_eq!(mcp(&app, "archiveManagedConversation", args).await, result);
}

#[tokio::test]
async fn pending_uncertain_and_canonical_work_is_protected() {
    use beeteam::{config::CorsConfig, repositories::records::Record};
    let (app, agent, _, _, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let store = db.stores().0;
    for state in [
        "queued",
        "preparing",
        "running",
        "awaiting_approval",
        "uncertain",
        "future_state",
        "canonical",
        "approval",
    ] {
        let mut u = store.begin().await.unwrap();
        let mut conv = Record::new(
            "managed_conversations",
            json!({"agentId":id(&agent),"configurationVersion":1,"installationId":"other-installation","title":state,"canonical":state=="canonical"}),
        );
        if state == "approval" {
            conv.archived_at = Some(conv.updated_at);
        }
        let cid = conv.id;
        u.records.insert(conv);
        let req = Record::new(
            "managed_requests",
            json!({"agentId":id(&agent),"conversationId":cid,"state":if state=="approval"{"completed"}else{state}}),
        );
        if state == "approval" {
            u.records.insert(Record::new(
                "managed_approvals",
                json!({"requestId":req.id,"agentId":id(&agent),"state":"pending"}),
            ));
        }
        u.records.insert(req);
        u.commit().await.unwrap();
        let path = format!("/api/v2/agent-conversations/{cid}");
        let out = if state == "approval" {
            request(&app, "DELETE", &path, Value::Null, Some(1)).await
        } else {
            request(
                &app,
                "POST",
                &format!("{path}/archive"),
                Value::Null,
                Some(1),
            )
            .await
        };
        assert_eq!(out.0, 409, "{state}: {out:?}");
        assert_eq!(get(&app, &path).await["version"], 1);
    }
}

#[tokio::test]
async fn archive_pages_cover_direct_conversations_and_tied_dates() {
    use beeteam::{config::CorsConfig, repositories::records::Record};
    let (app, agent, _, _, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let store = db.stores().0;
    let mut u = store.begin().await.unwrap();
    let mut ids = Vec::new();
    let time = chrono::DateTime::parse_from_rfc3339("2026-11-30T00:00:00.123456Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    for i in 0..5 {
        let mut row = Record::new(
            "managed_conversations",
            json!({"agentId":id(&agent),"title":format!("old {i}"),"configurationVersion":1,"installationId":"old"}),
        );
        row.archived_at = Some(time);
        ids.push(row.id.to_string());
        u.records.insert(row);
    }
    u.records
        .get_mut("agents", uuid::Uuid::parse_str(id(&agent)).unwrap())
        .unwrap()
        .archived_at = Some(time);
    u.commit().await.unwrap();
    ids.sort();
    ids.reverse();
    let mut actual = Vec::new();
    let mut cursor = String::new();
    loop {
        let page = get(
            &app,
            &format!("/api/v2/archived-agent-conversations?limit=2{cursor}"),
        )
        .await;
        actual.extend(
            page["items"]
                .as_array()
                .unwrap()
                .iter()
                .map(|x| id(x).to_string()),
        );
        match page["nextCursor"].as_str() {
            Some(c) => {
                cursor = format!(
                    "&cursor={}",
                    url::form_urlencoded::byte_serialize(c.as_bytes()).collect::<String>()
                )
            }
            None => break,
        }
    }
    assert_eq!(actual, ids);
    let row = get(&app, &format!("/api/v2/agent-conversations/{}", ids[0])).await;
    assert_eq!(
        request(
            &app,
            "POST",
            &format!("/api/v2/agent-conversations/{}/restore", ids[0]),
            Value::Null,
            ver(&row)
        )
        .await
        .0,
        200
    );
}

#[tokio::test]
async fn archived_query_rejects_invalid_limits_and_foreign_cursor() {
    let (app, _, _, _) = configured().await;
    for q in [
        "limit=0",
        "limit=101",
        "cursor=sessions:foreign",
        "unknown=yes",
        "cursor=archived:v1:2026-11-30T00%3A00%3A00Z_not-a-uuid",
    ] {
        let out = request(
            &app,
            "GET",
            &format!("/api/v2/archived-agent-conversations?{q}"),
            Value::Null,
            None,
        )
        .await;
        assert_eq!(out.0, 400, "{out:?}");
    }
}

#[tokio::test]
async fn lifecycle_does_not_start_recovery_or_dispatch_other_work() {
    use beeteam::{
        config::CorsConfig,
        repositories::records::Record,
        services::managed_agents::{command, ManagedAgentService},
    };
    let (_, agent, _, provider, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let store = db.stores().0;
    let mut u = store.begin().await.unwrap();
    let idle = Record::new(
        "managed_conversations",
        json!({"agentId":id(&agent),"installationId":"isolated"}),
    );
    let busy = Record::new(
        "managed_conversations",
        json!({"agentId":id(&agent),"installationId":"isolated"}),
    );
    let request = Record::new(
        "managed_requests",
        json!({"agentId":id(&agent),"conversationId":busy.id,"state":"queued"}),
    );
    let (cid, rid) = (idle.id, request.id);
    u.records.insert(idle);
    u.records.insert(busy);
    u.records.insert(request);
    u.commit().await.unwrap();
    let service =
        ManagedAgentService::new(store.clone()).with_provider(provider.clone(), "isolated".into());
    let mut cmd = command("archive-conversation");
    cmd.params.insert("conversationId".into(), cid.to_string());
    cmd.expected_version = Some(1);
    cmd.idempotency_key = Some(uuid::Uuid::new_v4());
    service.write(cmd, "http").await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    let u = store.begin().await.unwrap();
    assert_eq!(
        u.records.get("managed_requests", rid).unwrap().data["state"],
        "queued"
    );
    u.rollback().await.unwrap();
    assert_eq!(provider.0.load(std::sync::atomic::Ordering::SeqCst), 0);
    assert_eq!(provider.2.load(std::sync::atomic::Ordering::SeqCst), 0);
}

#[tokio::test]
async fn send_archive_race_has_one_serial_winner() {
    let (app, agent, _, _) = configured().await;
    let requests = format!("/api/v2/agents/{}/requests", id(&agent));
    let sent = request(&app, "POST", &requests, json!({"content":"initial"}), None).await;
    wait_state(&app, &sent.1, "completed").await;
    let cid = sent.1["conversationId"].as_str().unwrap();
    let path = format!("/api/v2/agent-conversations/{cid}");
    let row = get(&app, &path).await;
    let archive_path = format!("{path}/archive");
    let (send, archive) = tokio::join!(
        request(
            &app,
            "POST",
            &requests,
            json!({"content":"hold","conversationId":cid}),
            None
        ),
        request(&app, "POST", &archive_path, Value::Null, ver(&row))
    );
    match (send.0, archive.0) {
        (409, 200) => assert!(get(&app, &path).await["archivedAt"].is_string()),
        (202, 409 | 412) => {
            wait_state(&app, &send.1, "running").await;
            let request_path = format!("/api/v2/agent-requests/{}", id(&send.1));
            let mut cancelled = false;
            // Provider-start notifications may advance the request after observing running.
            // A known 412 has no side effect; refresh its precondition for test cleanup.
            for _ in 0..10 {
                let snapshot = get(&app, &request_path).await;
                let cancel = request(
                    &app,
                    "POST",
                    &format!("{request_path}/cancel"),
                    Value::Null,
                    ver(&snapshot["request"]),
                )
                .await;
                if cancel.0 == 200 {
                    cancelled = true;
                    break;
                }
                assert_eq!(cancel.0, 412, "{cancel:?}");
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            assert!(cancelled, "test request must be cancelled");
            wait_state(&app, &send.1, "cancelled").await;
        }
        _ => panic!("nonserial outcomes: {send:?} {archive:?}"),
    }
}
