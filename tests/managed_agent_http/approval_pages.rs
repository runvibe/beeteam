use super::*;

#[tokio::test]
async fn team_approvals_page_by_uuid_and_follow_transfer() {
    use axum::{body::Body, http::Request};
    use beeteam::repositories::records::Record;
    use http_body_util::BodyExt;
    use tower::ServiceExt;
    let (app, worker, worker_leads, _, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let leader = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Leader A"}),
        None,
    )
    .await;
    let leader_b = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Leader B"}),
        None,
    )
    .await;
    let team = ok(&app, "POST", "/api/v2/teams", json!({"name":"A","leaderId":id(&leader),"workerIds":[id(&worker)],"coordinationContext":manual()}), None).await;
    let other = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"B","leaderId":id(&leader_b),"coordinationContext":manual()}),
        None,
    )
    .await;
    let base = format!("/api/v2/teams/{}/managed-approvals", id(&team));
    assert_eq!(get(&app, &base).await["items"], json!([]));
    let (store, _) = db.stores();
    let mut unit = store.begin().await.unwrap();
    let worker_id = Uuid::parse_str(id(&worker)).unwrap();
    let conversation = unit.records.insert(Record::new(
        "managed_conversations",
        json!({"agentId":worker_id,"title":"approval fixture"}),
    ));
    let request_id = unit.records.insert(Record::new("managed_requests", json!({
        "agentId":worker_id,"conversationId":conversation,"taskId":null,"configurationVersion":1,
        "state":"completed","origin":{"transport":"http","label":null},"error":null
    })));
    let mut ids = Vec::new();
    for n in 0..53 {
        let row = Record::new(
            "managed_approvals",
            json!({"agentId":worker_id,"requestId":request_id,
            "state":"pending","kind":"network","description":format!("Approval {n}"),"expiresAt":null}),
        );
        ids.push(row.id.to_string());
        unit.records.insert(row);
    }
    for state in ["accepted", "expired"] {
        unit.records.insert(Record::new("managed_approvals", json!({"agentId":worker_id,"requestId":request_id,"state":state,"kind":"network","description":"Excluded","expiresAt":null})));
    }
    let mut deleted = Record::new(
        "managed_approvals",
        json!({"agentId":worker_id,"requestId":request_id,"state":"pending","kind":"network","description":"Deleted","expiresAt":null}),
    );
    deleted.deleted_at = Some(chrono::Utc::now());
    unit.records.insert(deleted);
    unit.records
        .get_mut("agents", worker_id)
        .unwrap()
        .archived_at = Some(chrono::Utc::now());
    unit.commit().await.unwrap();
    ids.sort_by(|a, b| b.cmp(a));

    let first = get(&app, &base).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 50);
    let got: Vec<_> = first["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| id(&x["approval"]).to_owned())
        .collect();
    assert_eq!(got, ids[..50]);
    let cursor = first["nextCursor"].as_str().unwrap();
    let second = get(&app, &format!("{base}?cursor={cursor}")).await;
    let got: Vec<_> = second["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| id(&x["approval"]).to_owned())
        .collect();
    assert_eq!(got, ids[50..]);
    assert!(second["nextCursor"].is_null());
    assert_eq!(
        get(&app, &format!("{base}?limit=1")).await["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    for url in [
        format!("{base}?limit=0"),
        format!("{base}?limit=101"),
        format!("{base}?cursor=invalid"),
        format!(
            "/api/v2/teams/{}/managed-approvals?cursor={cursor}",
            id(&other)
        ),
    ] {
        let response = request(&app, "GET", &url, json!({}), None).await;
        assert_eq!(response.0, 400, "{response:?}");
        assert_eq!(response.1["code"], "invalid_request");
    }
    let missing = request(
        &app,
        "GET",
        &format!("/api/v2/teams/{}/managed-approvals", Uuid::now_v7()),
        json!({}),
        None,
    )
    .await;
    assert_eq!(missing.0, 404);
    assert_eq!(missing.1["code"], "not_found");
    let mcp=app.clone().oneshot(Request::builder().method("POST").uri("/mcp").header("host","127.0.0.1").header("content-type","application/json").header("accept","application/json, text/event-stream").header("mcp-protocol-version","2025-11-25").body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"listTeamManagedApprovals","arguments":{"params":{"teamId":id(&team)}}}}).to_string())).unwrap()).await.unwrap();
    let result: Value =
        serde_json::from_slice(&mcp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(result["result"]["isError"], false, "{result}");
    assert_eq!(result["result"]["structuredContent"]["data"], first);
    assert_eq!(
        get(
            &app,
            &format!("/api/v2/teams/{}/managed-approvals", id(&worker_leads))
        )
        .await["items"],
        json!([])
    );

    let mut unit = store.begin().await.unwrap();
    unit.records
        .get_mut("managed_approvals", Uuid::parse_str(&ids[50]).unwrap())
        .unwrap()
        .data["state"] = json!("accepted");
    unit.commit().await.unwrap();
    assert_eq!(
        get(&app, &format!("{base}?cursor={cursor}")).await["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    let mut unit = store.begin().await.unwrap();
    let membership = unit
        .records
        .list("memberships")
        .into_iter()
        .find(|r| r.reference("agentId") == Some(worker_id))
        .unwrap()
        .id;
    let row = unit.records.get_mut("memberships", membership).unwrap();
    row.deleted_at = Some(chrono::Utc::now());
    unit.commit().await.unwrap();
    assert_eq!(get(&app, &base).await["items"], json!([]));
    let mut unit = store.begin().await.unwrap();
    unit.records.insert(Record::new(
        "memberships",
        json!({"agentId":worker_id,"teamId":id(&other)}),
    ));
    unit.commit().await.unwrap();
    assert_eq!(
        get(
            &app,
            &format!("/api/v2/teams/{}/managed-approvals?limit=100", id(&other))
        )
        .await["items"]
            .as_array()
            .unwrap()
            .len(),
        52
    );
}

#[tokio::test]
async fn team_approvals_hydrate_one_consistent_snapshot_during_writes() {
    use beeteam::repositories::records::Record;
    let (app, worker, _, _, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let leader = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Snapshot leader"}),
        None,
    )
    .await;
    let team = ok(&app, "POST", "/api/v2/teams", json!({"name":"Snapshot team","leaderId":id(&leader),"workerIds":[id(&worker)],"coordinationContext":manual()}), None).await;
    let route = format!("/api/v2/teams/{}/managed-approvals", id(&team));
    assert_eq!(get(&app, &route).await["items"], json!([]));
    let (store, _) = db.stores();
    let worker_id = Uuid::parse_str(id(&worker)).unwrap();
    let mut unit = store.begin().await.unwrap();
    unit.records.get_mut("agents", worker_id).unwrap().data["name"] = json!("Snapshot A");
    let conversation = unit.records.insert(Record::new(
        "managed_conversations",
        json!({"agentId":worker_id,"title":"snapshot fixture"}),
    ));
    let request_id = unit.records.insert(Record::new("managed_requests", json!({
        "agentId":worker_id,"conversationId":conversation,"taskId":null,"configurationVersion":1,
        "state":"completed","origin":{"transport":"http","label":null},"error":null
    })));
    unit.records.insert(Record::new(
        "managed_approvals",
        json!({
            "agentId":worker_id,"requestId":request_id,"state":"pending","kind":"network",
            "description":"Snapshot","expiresAt":null
        }),
    ));
    unit.commit().await.unwrap();
    let writer_store = store.clone();
    let writer = tokio::spawn(async move {
        for i in 0..50 {
            let mut u = writer_store.begin().await.unwrap();
            let (name, state) = if i % 2 == 0 {
                ("Snapshot B", "failed")
            } else {
                ("Snapshot A", "completed")
            };
            u.records.get_mut("agents", worker_id).unwrap().data["name"] = json!(name);
            u.records
                .get_mut("managed_requests", request_id)
                .unwrap()
                .data["state"] = json!(state);
            u.commit().await.unwrap();
            tokio::task::yield_now().await;
        }
    });
    for _ in 0..50 {
        let page = get(&app, &route).await;
        let item = &page["items"][0];
        assert!(
            matches!(
                (
                    item["agent"]["name"].as_str(),
                    item["request"]["state"].as_str()
                ),
                (Some("Snapshot A"), Some("completed")) | (Some("Snapshot B"), Some("failed"))
            ),
            "{page}"
        );
    }
    writer.await.unwrap();
}
