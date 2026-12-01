#![cfg(feature = "mcp")]
mod support;
use axum::{body::Body, http::Request, Router};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use support::*;
use tower::ServiceExt;

async fn setup() -> (Router, Value, Value, Value) {
    setup_on(app().await).await
}
async fn setup_on(app: Router) -> (Router, Value, Value, Value) {
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Status fixture"}),
        None,
    )
    .await;
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Usage","leaderId":id(&agent),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Usage","teamId":id(&team)}),
        None,
    )
    .await;
    let task=ok(&app,"POST",&format!("/api/v2/boards/{}/tasks",id(&board)),json!({"title":"Status task","workScope":test_project_scope(),"authorAgentId":id(&agent),"executorAgentId":id(&agent),"coordinationContext":manual()}),None).await;
    (app, agent, board, task)
}
fn execution(task: &Value, board: &Value) -> Value {
    json!({"commitReport":{"hasCommits":false,"commits":[]},"usageReport":session_usage(task["executorAgentId"].as_str().unwrap()),"summary":"Historical Markdown","currentSummary":"Current synthesis","outcome":"progress","statusId":task["statusId"],"deliverables":[],"pending":[],"executionContext":{"rootTaskId":id(task),"originBoardId":id(board)}})
}

fn args(task: &Value, body: Value) -> Value {
    json!({"params":{"taskId":id(task)},"actor":{"kind":"human"},"expectedVersion":task["version"],"idempotencyKey":uuid::Uuid::new_v4(),"body":body})
}

#[tokio::test]
async fn status_changes_require_summary_in_http_and_mcp_without_side_effects() {
    let (app, _, board, task) = setup().await;
    let path = format!("/api/v2/tasks/{}", id(&task));
    let history = get(&app, &format!("{path}/timeline")).await;
    for target in board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["id"] != task["statusId"])
    {
        for synthesis in [Some(json!("A synthesis is not an execution summary")), None] {
            let mut body = json!({"statusId":target["id"],"beforeTaskId":null});
            if let Some(synthesis) = synthesis {
                body["currentSummary"] = synthesis;
            }
            let (status, error) = request(
                &app,
                "PUT",
                &format!("{path}/position"),
                body.clone(),
                ver(&task),
            )
            .await;
            assert_eq!(status, 409, "{error}");
            assert_eq!(error["code"], "summary_required");
            let rpc = tool(&app, "moveTask", args(&task, body)).await;
            assert_eq!(rpc["isError"], true, "{rpc}");
            assert!(rpc.to_string().contains("summary_required"));
        }
    }
    // PATCH has no status field, even when it equals the current value.
    for target in board["statuses"].as_array().unwrap() {
        let body = json!({"statusId":target["id"],"currentSummary":"Not an execution summary"});
        let (status, error) = request(&app, "PATCH", &path, body.clone(), ver(&task)).await;
        assert_eq!(status, 400, "{error}");
        assert_eq!(error["code"], "invalid_request");
        assert_eq!(
            tool(&app, "updateTask", args(&task, body)).await["isError"],
            true
        );
    }
    let rpc=tool(&app,"record_progress",json!({"taskId":id(&task),"actor":{"kind":"human"},"expectedVersion":task["version"],"idempotencyKey":uuid::Uuid::new_v4(),"statusId":board["statuses"][1]["id"],"currentSummary":"Cannot bypass"})).await;
    assert_eq!(rpc["isError"], true, "{rpc}");
    assert_eq!(get(&app, &path).await, task);
    assert_eq!(get(&app, &format!("{path}/timeline")).await, history);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        0
    );
}

#[tokio::test]
async fn initial_status_reordering_and_progress_remain_independent() {
    let (app, agent, board, first) = setup().await;
    let next = board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] != first["statusId"] && s["isDone"] == false)
        .unwrap();
    let task=ok(&app,"POST",&format!("/api/v2/boards/{}/tasks",id(&board)),json!({"title":"Explicit initial status","statusId":next["id"],"workScope":test_project_scope(),"authorAgentId":id(&agent),"executorAgentId":id(&agent),"coordinationContext":manual()}),None).await;
    assert_eq!(task["statusId"], next["id"]);
    let path = format!("/api/v2/tasks/{}", id(&task));
    let task = ok(
        &app,
        "PUT",
        &format!("{path}/position"),
        json!({"statusId":task["statusId"],"beforeTaskId":null}),
        ver(&task),
    )
    .await;
    let task=ok(&app,"PATCH",&path,json!({"progress":{"percent":25,"note":"Independent progress"},"currentSummary":"Progress only"}),ver(&task)).await;
    assert_eq!(task["statusId"], next["id"]);
    assert_eq!(task["progress"]["percent"], 25);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        0
    );
    let done = board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["isDone"] == true)
        .unwrap();
    let mut body = execution(&task, &board);
    body["statusId"] = done["id"].clone();
    body["outcome"] = json!("completed");
    let result = ok(
        &app,
        "POST",
        &format!("{path}/execution-summaries"),
        body,
        ver(&task),
    )
    .await;
    let final_task = &result["task"];
    let reordered = tool(
        &app,
        "moveTask",
        args(
            final_task,
            json!({"statusId":done["id"],"beforeTaskId":null}),
        ),
    )
    .await;
    assert_eq!(reordered["isError"], false, "{reordered}");
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        1
    );
}

#[tokio::test]
async fn summary_transition_snapshot_and_replay_are_atomic_and_historical() {
    let (app, _, board, task) = setup().await;
    let next = board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] != task["statusId"] && s["isDone"] == false)
        .unwrap();
    let path = format!("/api/v2/tasks/{}", id(&task));
    let route = format!("{path}/execution-summaries");
    let mut body = execution(&task, &board);
    body["statusId"] = next["id"].clone();
    let key = uuid::Uuid::new_v4();
    let (status, result) = request_key(&app, "POST", &route, body.clone(), ver(&task), key).await;
    assert_eq!(status, 201, "{result}");
    let snapshot = json!({"id":next["id"],"name":next["name"],"isDone":false});
    assert_eq!(result["task"]["statusId"], next["id"]);
    assert_eq!(result["executionSummary"]["statusObserved"], snapshot);
    let mut same = execution(&result["task"], &board);
    same["statusId"] = next["id"].clone();
    let same_result = tool(&app, "createExecutionSummary", args(&result["task"], same)).await;
    assert_eq!(same_result["isError"], false, "{same_result}");
    assert_eq!(
        same_result["structuredContent"]["data"]["executionSummary"]["statusObserved"],
        snapshot
    );
    ok(
        &app,
        "PATCH",
        &format!("/api/v2/boards/{}/statuses/{}", id(&board), id(next)),
        json!({"name":"Renamed later"}),
        ver(next),
    )
    .await;
    let live = get(&app, &path).await;
    let mut back = execution(&live, &board);
    back["statusId"] = task["statusId"].clone();
    ok(&app, "POST", &route, back, ver(&live)).await;
    let revised = ok(
        &app,
        "POST",
        &format!(
            "{route}/{}/usage-revisions",
            id(&result["executionSummary"])
        ),
        unavailable_usage(),
        ver(&result["executionSummary"]),
    )
    .await;
    assert_eq!(revised["statusObserved"], snapshot);
    assert_eq!(revised["usageReport"]["statusObserved"], snapshot);
    let before = get(&app, &path).await;
    let history = get(&app, &format!("{path}/timeline")).await;
    let usage = get(&app, &format!("{path}/usage")).await;
    let point = usage["timeline"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["summaryId"] == result["executionSummary"]["id"])
        .unwrap();
    assert_eq!(point["statusObserved"], snapshot);
    let (status, replayed) = request_key(&app, "POST", &route, body.clone(), ver(&task), key).await;
    assert_eq!(status, 201);
    assert_eq!(replayed, result);
    let mut replay_args = args(&task, body);
    replay_args["idempotencyKey"] = json!(key);
    assert_eq!(
        tool(&app, "createExecutionSummary", replay_args).await["structuredContent"]["data"],
        result
    );
    assert_eq!(get(&app, &path).await, before);
    assert_eq!(get(&app, &format!("{path}/timeline")).await, history);
}

#[tokio::test]
async fn close_activity_rolls_back_failures_and_replays_valid_transition() {
    let (app, _, board, task) = setup().await;
    let next = board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] != task["statusId"] && s["isDone"] == false)
        .unwrap();
    let path = format!("/api/v2/tasks/{}", id(&task));
    let mut body = execution(&task, &board);
    body["statusId"] = next["id"].clone();
    let close = json!({"taskId":id(&task),"actor":{"kind":"human"},"expectedVersion":task["version"],"idempotencyKey":uuid::Uuid::new_v4(),"block":{"blocked":true,"reason":"Dependency"},"comment":"Atomic comment","execution":body});
    let history = get(&app, &format!("{path}/timeline")).await;
    let mut missing = close.clone();
    missing.as_object_mut().unwrap().remove("execution");
    assert_eq!(tool(&app, "close_activity", missing).await["isError"], true);
    let mut invalid = close.clone();
    invalid["execution"]["executionContext"]["rootTaskId"] = json!(uuid::Uuid::now_v7());
    let failed = tool(&app, "close_activity", invalid).await;
    assert_eq!(failed["isError"], true, "{failed}");
    assert_eq!(get(&app, &path).await, task);
    assert_eq!(get(&app, &format!("{path}/timeline")).await, history);
    assert_eq!(get(&app, &format!("{path}/comments")).await["total"], 0);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        0
    );
    let result = tool(&app, "close_activity", close.clone()).await;
    assert_eq!(result["isError"], false, "{result}");
    assert_eq!(result["structuredContent"]["task"]["statusId"], next["id"]);
    let replay = tool(&app, "close_activity", close).await;
    assert_eq!(replay, result);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        1
    );
    assert_eq!(get(&app, &format!("{path}/comments")).await["total"], 1);
}
async fn tool(app: &Router, name: &str, args: Value) -> Value {
    let r=app.clone().oneshot(Request::builder().method("POST").uri("/mcp").header("host","127.0.0.1").header("content-type","application/json").header("accept","application/json, text/event-stream").header("mcp-protocol-version","2025-11-25").body(Body::from(json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}}).to_string())).unwrap()).await.unwrap();
    serde_json::from_slice::<Value>(&r.into_body().collect().await.unwrap().to_bytes()).unwrap()
        ["result"]
        .clone()
}

#[tokio::test]
async fn manual_moves_preserve_work_and_authorship_with_cross_transport_replay() {
    let (app, _, board, task) = setup().await;
    let path = format!("/api/v2/tasks/{}", id(&task));
    let mut body = execution(&task, &board);
    body["progress"] = json!({"percent":35,"note":"Recorded work"});
    let recorded = ok(
        &app,
        "POST",
        &format!("{path}/execution-summaries"),
        body,
        ver(&task),
    )
    .await;
    let task = &recorded["task"];
    let overview = get(&app, &format!("{path}/overview")).await;
    let summaries = get(&app, &format!("{path}/execution-summaries")).await;
    let done = board["statuses"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["isDone"] == true)
        .unwrap();
    let key = uuid::Uuid::now_v7();
    let body = json!({"statusId":done["id"],"beforeTaskId":null,"manual":true});
    let (status, moved) = request_key(
        &app,
        "PUT",
        &format!("{path}/position"),
        body.clone(),
        ver(task),
        key,
    )
    .await;
    assert_eq!(status, 200, "{moved}");
    assert_eq!(moved["statusId"], done["id"]);
    for field in [
        "currentSummary",
        "progress",
        "latestExecutionSummaryId",
        "executionContext",
        "workScope",
        "block",
    ] {
        assert_eq!(moved[field], task[field], "Manual movement changed {field}");
    }
    let after = get(&app, &format!("{path}/overview")).await;
    assert_eq!(after["currentSummaryMeta"], overview["currentSummaryMeta"]);
    assert_eq!(after["progressHistory"], overview["progressHistory"]);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await,
        summaries
    );
    let history = get(&app, &format!("{path}/timeline")).await;
    let event = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["data"]["manual"] == true)
        .unwrap();
    assert_eq!(event["type"], "position.changed");
    assert_eq!(event["actorKind"], "human");
    assert_eq!(event["data"]["previousStatusId"], task["statusId"]);
    assert!(event["data"].get("currentSummary").is_none());
    assert!(event["data"].get("previousCurrentSummary").is_none());
    let mut arguments = args(task, body.clone());
    arguments["idempotencyKey"] = json!(key);
    let replay = tool(&app, "moveTask", arguments.clone()).await;
    assert_eq!(replay["isError"], false, "{replay}");
    assert_eq!(replay["structuredContent"]["data"], moved);
    assert_eq!(get(&app, &format!("{path}/timeline")).await, history);
    arguments["expectedVersion"] = moved["version"].clone();
    let conflict = tool(&app, "moveTask", arguments).await;
    assert_eq!(conflict["isError"], true, "{conflict}");
    assert!(conflict.to_string().contains("idempotency"), "{conflict}");
    let back = json!({"statusId":task["statusId"],"beforeTaskId":null,"manual":true});
    let back_key = uuid::Uuid::now_v7();
    let mut arguments = args(&moved, back.clone());
    arguments["idempotencyKey"] = json!(back_key);
    let reopened = tool(&app, "moveTask", arguments).await;
    assert_eq!(reopened["isError"], false, "{reopened}");
    assert_eq!(
        reopened["structuredContent"]["data"]["statusId"],
        task["statusId"]
    );
    let (status, same) = request_key(
        &app,
        "PUT",
        &format!("{path}/position"),
        back,
        ver(&moved),
        back_key,
    )
    .await;
    assert_eq!(status, 200, "{same}");
    assert_eq!(same, reopened["structuredContent"]["data"]);
    let (status, old_replay) = request_key(
        &app,
        "PUT",
        &format!("{path}/position"),
        body,
        ver(task),
        key,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(old_replay, moved);
    let after = get(&app, &format!("{path}/overview")).await;
    assert_eq!(after["currentSummaryMeta"], overview["currentSummaryMeta"]);
    assert_eq!(after["progressHistory"], overview["progressHistory"]);
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await,
        summaries
    );
}

#[tokio::test]
async fn manual_moves_validate_actor_envelope_and_preserve_empty_work_state() {
    let (app, agent, board, task) = setup().await;
    let path = format!("/api/v2/tasks/{}", id(&task));
    let route = format!("{path}/position");
    let body = json!({"statusId":board["statuses"][1]["id"],"beforeTaskId":null,"manual":true});
    let history = get(&app, &format!("{path}/timeline")).await;
    for variant in [
        "agent",
        "summary",
        "missing-key",
        "v4-key",
        "missing-version",
        "stale-version",
    ] {
        let mut arguments = args(&task, body.clone());
        arguments["idempotencyKey"] = json!(uuid::Uuid::now_v7());
        match variant {
            "agent" => arguments["actor"] = json!({"kind":"agent","id":id(&agent)}),
            "summary" => arguments["body"]["currentSummary"] = json!("Not a work update"),
            "missing-key" => {
                arguments.as_object_mut().unwrap().remove("idempotencyKey");
            }
            "v4-key" => arguments["idempotencyKey"] = json!(uuid::Uuid::new_v4()),
            "missing-version" => {
                arguments.as_object_mut().unwrap().remove("expectedVersion");
            }
            "stale-version" => {
                arguments["expectedVersion"] = json!(task["version"].as_i64().unwrap() + 1)
            }
            _ => unreachable!(),
        }
        let result = tool(&app, "moveTask", arguments).await;
        assert_eq!(result["isError"], true, "{variant}: {result}");
    }
    assert_eq!(get(&app, &path).await, task);
    assert_eq!(get(&app, &format!("{path}/timeline")).await, history);
    let mut invalid = body.clone();
    invalid["currentSummary"] = json!("Not a work update");
    assert_eq!(
        request(&app, "PUT", &route, invalid, ver(&task)).await.0,
        400
    );
    assert_eq!(
        request_key(
            &app,
            "PUT",
            &route,
            body.clone(),
            ver(&task),
            uuid::Uuid::new_v4()
        )
        .await
        .0,
        400
    );
    let moved = ok(&app, "PUT", &route, body, ver(&task)).await;
    assert_eq!(moved["currentSummary"], "");
    assert_eq!(moved["progress"], task["progress"]);
    assert!(moved["latestExecutionSummaryId"].is_null());
    let overview = get(&app, &format!("{path}/overview")).await;
    assert!(overview["currentSummaryMeta"].is_null());
    assert_eq!(
        get(&app, &format!("{path}/execution-summaries")).await["total"],
        0
    );
}

#[tokio::test]
async fn manual_moves_keep_sibling_anchors_and_archive_guards() {
    let (app, agent, board, first) = setup().await;
    let task_body = json!({"title":"Sibling","workScope":test_project_scope(),"authorAgentId":id(&agent),"executorAgentId":id(&agent),"coordinationContext":manual()});
    let create_path = format!("/api/v2/boards/{}/tasks", id(&board));
    let sibling = ok(&app, "POST", &create_path, task_body.clone(), None).await;
    let mut child_body = task_body;
    child_body["parentId"] = first["id"].clone();
    let child = ok(&app, "POST", &create_path, child_body, ver(&first)).await;
    let first = get(&app, &format!("/api/v2/tasks/{}", id(&first))).await;
    let route = format!("/api/v2/tasks/{}/position", id(&first));
    for anchor in [&first, &child] {
        let body = json!({"statusId":first["statusId"],"beforeTaskId":anchor["id"],"manual":true});
        assert_eq!(request(&app, "PUT", &route, body, ver(&first)).await.0, 400);
    }
    let moved = ok(
        &app,
        "PUT",
        &route,
        json!({"statusId":first["statusId"],"beforeTaskId":sibling["id"],"manual":true}),
        ver(&first),
    )
    .await;
    let list = get(
        &app,
        &format!(
            "{create_path}?rootOnly=true&statusId={}&sortBy=position&sortOrder=asc",
            first["statusId"].as_str().unwrap()
        ),
    )
    .await;
    assert_eq!(list["items"][0]["id"], first["id"]);
    assert_eq!(list["items"][1]["id"], sibling["id"]);
    let archived = ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/archive", id(&moved)),
        json!({"archived":true}),
        ver(&moved),
    )
    .await;
    let (_, error) = request(
        &app,
        "PUT",
        &route,
        json!({"statusId":board["statuses"][1]["id"],"beforeTaskId":null,"manual":true}),
        ver(&archived),
    )
    .await;
    assert_eq!(error["code"], "archived_resource");
    let child = get(&app, &format!("/api/v2/tasks/{}", id(&child))).await;
    let (_, error) = request(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/position", id(&child)),
        json!({"statusId":board["statuses"][1]["id"],"beforeTaskId":null,"manual":true}),
        ver(&child),
    )
    .await;
    assert_eq!(error["code"], "archived_resource");
}

#[tokio::test]
async fn manual_board_order_preserves_interleaved_parent_groups_and_appends_globally() {
    let (app, agent, board, first) = setup().await;
    let create_path = format!("/api/v2/boards/{}/tasks", id(&board));
    let body = json!({"title":"Sibling","workScope":test_project_scope(),"authorAgentId":id(&agent),"executorAgentId":id(&agent),"coordinationContext":manual()});
    let sibling = ok(&app, "POST", &create_path, body.clone(), None).await;
    let mut child_body = body;
    child_body["parentId"] = first["id"].clone();
    let child = ok(&app, "POST", &create_path, child_body, ver(&first)).await;
    let first = get(&app, &format!("/api/v2/tasks/{}", id(&first))).await;
    let target = &board["statuses"][1]["id"];
    for task in [&child, &first] {
        let current = get(&app, &format!("/api/v2/tasks/{}", id(task))).await;
        ok(
            &app,
            "PUT",
            &format!("/api/v2/tasks/{}/position", id(task)),
            json!({"statusId":target,"beforeTaskId":null,"manual":true}),
            ver(&current),
        )
        .await;
    }
    let current = get(&app, &format!("/api/v2/tasks/{}", id(&sibling))).await;
    ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/position", id(&sibling)),
        json!({"statusId":target,"beforeTaskId":first["id"],"manual":true}),
        ver(&current),
    )
    .await;
    let list_path = format!(
        "{create_path}?statusId={}&sortBy=position&sortOrder=asc",
        target.as_str().unwrap()
    );
    let list = get(&app, &list_path).await;
    let ids = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|task| task["id"].clone())
        .collect::<Vec<_>>();
    assert_eq!(
        ids,
        vec![
            child["id"].clone(),
            sibling["id"].clone(),
            first["id"].clone()
        ]
    );
    let current = get(&app, &format!("/api/v2/tasks/{}", id(&child))).await;
    let moved = ok(
        &app,
        "PUT",
        &format!("/api/v2/tasks/{}/position", id(&child)),
        json!({"statusId":target,"beforeTaskId":null,"manual":true}),
        ver(&current),
    )
    .await;
    assert_eq!(moved["parentId"], child["parentId"]);
    let list = get(&app, &list_path).await;
    let ids = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|task| task["id"].clone())
        .collect::<Vec<_>>();
    assert_eq!(
        ids,
        vec![
            sibling["id"].clone(),
            first["id"].clone(),
            child["id"].clone()
        ]
    );
}
