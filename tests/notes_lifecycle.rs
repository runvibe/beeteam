mod support;
use serde_json::json;
use support::*;
use uuid::Uuid;

#[tokio::test]
async fn note_lifecycle_replay_and_board_filters() {
    let app = app().await;
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Agent"}),
        None,
    )
    .await;
    let confirmation =
        json!({"mode":"manual","source":"direct-human","confirmationId":Uuid::now_v7()});
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Team","leaderId":id(&agent),"coordinationContext":confirmation}),
        None,
    )
    .await;
    assert_eq!(
        team["creationContext"]["confirmationId"],
        confirmation["confirmationId"]
    );
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Board","teamId":id(&team),"autonomyMode":"automatic"}),
        None,
    )
    .await;
    let board_path = format!("/api/v2/boards/{}", id(&board));
    let status = id(&board["statuses"][0]);
    let done = id(board["statuses"].as_array().unwrap().last().unwrap());
    let task = ok(&app,"POST",&format!("{board_path}/tasks"),json!({"title":"Common task","authorAgentId":id(&agent),"executorAgentId":id(&agent),"coordinationContext":{"mode":"automatic","source":"direct-human","confirmationId":Uuid::now_v7()},"workScope":test_project_scope(),"autonomyMode":"manual"}),None).await;
    assert_eq!(task["currentSummary"], "");
    let raw = "# Example\r\n\r\n- [x] **ok**\r\n";
    let note = ok(
        &app,
        "POST",
        &format!("{board_path}/notes"),
        json!({"title":" Common note ","content":raw,"statusId":status}),
        None,
    )
    .await;
    assert_eq!(note["title"], "Common note");
    assert_eq!(note["content"], raw);
    let path = format!("/api/v2/notes/{}", id(&note));
    let cards = get(
        &app,
        &format!("{board_path}/cards?statusId={status}&limit=1&title=Common"),
    )
    .await;
    assert_eq!(cards["total"], 2);
    assert_eq!(cards["noteTotal"], 1);
    assert_eq!(cards["taskTotal"], 1);
    assert_eq!(cards["items"][0]["kind"], "task");
    assert_eq!(cards["items"][0]["task"]["id"], task["id"]);
    let cards = get(
        &app,
        &format!("{board_path}/cards?statusId={status}&offset=1"),
    )
    .await;
    assert_eq!(cards["items"][0]["note"]["id"], note["id"]);
    assert!(cards["items"][0]["note"].get("content").is_none());
    let filtered = get(
        &app,
        &format!("{board_path}/cards?statusId={status}&blocked=false"),
    )
    .await;
    assert_eq!(filtered["noteTotal"], 0);
    let key = Uuid::now_v7();
    let edit = json!({"content":"Updated"});
    let (status, edited) = request_key(&app, "PATCH", &path, edit.clone(), ver(&note), key).await;
    assert_eq!(status, 200, "{edited}");
    let moved = ok(
        &app,
        "POST",
        &format!("{path}/move"),
        json!({"statusId":done}),
        ver(&edited),
    )
    .await;
    assert_eq!(moved["statusId"], done);
    assert_eq!(
        request_key(&app, "PATCH", &path, edit.clone(), ver(&note), key)
            .await
            .1,
        edited
    );
    assert_eq!(
        request_key(&app, "PATCH", &path, edit.clone(), ver(&edited), key)
            .await
            .0,
        409
    );
    assert_eq!(
        request(&app, "PATCH", &path, edit.clone(), ver(&note))
            .await
            .0,
        412
    );
    let archived = ok(
        &app,
        "POST",
        &format!("{path}/archive"),
        json!({"archived":true}),
        ver(&moved),
    )
    .await;
    assert_eq!(
        request(&app, "PATCH", &path, edit, ver(&archived)).await.0,
        409
    );
    let deleted = ok(&app, "DELETE", &path, json!({}), ver(&archived)).await;
    assert!(deleted["deletedAt"].is_string());
    assert_eq!(request(&app, "GET", &path, json!({}), None).await.0, 404);
}

#[tokio::test]
async fn board_and_column_archive_guards_preserve_history() {
    let app = app().await;
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Owner"}),
        None,
    )
    .await;
    let team = ok(
        &app,
        "POST",
        "/api/v2/teams",
        json!({"name":"Team","leaderId":id(&agent),"coordinationContext":manual()}),
        None,
    )
    .await;
    let board = ok(
        &app,
        "POST",
        "/api/v2/boards",
        json!({"name":"Board","teamId":id(&team)}),
        None,
    )
    .await;
    let board_path = format!("/api/v2/boards/{}", id(&board));
    let first = &board["statuses"][0];
    let second = &board["statuses"][1];
    let status_path = format!("{board_path}/statuses/{}", id(first));
    let note = ok(
        &app,
        "POST",
        &format!("{board_path}/notes"),
        json!({"statusId":id(first),"title":"keep","content":"text"}),
        None,
    )
    .await;
    let path = format!("/api/v2/notes/{}", id(&note));
    assert_eq!(
        request(
            &app,
            "POST",
            &format!("{path}/move"),
            json!({"statusId":id(second),"beforeNoteId":id(&note)}),
            ver(&note)
        )
        .await
        .0,
        400
    );
    assert_eq!(
        request(
            &app,
            "PATCH",
            &status_path,
            json!({"archived":true}),
            ver(first)
        )
        .await
        .1["code"],
        "status_in_use"
    );
    let archived = ok(
        &app,
        "POST",
        &format!("{path}/archive"),
        json!({"archived":true}),
        ver(&note),
    )
    .await;
    ok(
        &app,
        "PATCH",
        &status_path,
        json!({"archived":true}),
        ver(first),
    )
    .await;
    let list = get(&app, &format!("{board_path}/notes?archived=true")).await;
    assert_eq!(list["items"][0]["id"], note["id"]);
    assert_eq!(
        request(
            &app,
            "POST",
            &format!("{path}/archive"),
            json!({"archived":false}),
            ver(&archived)
        )
        .await
        .1["code"],
        "archived_resource"
    );
    let restored = ok(
        &app,
        "POST",
        &format!("{path}/archive"),
        json!({"archived":false,"restoreStatusId":id(second)}),
        ver(&archived),
    )
    .await;
    assert_eq!(restored["statusId"], second["id"]);
    let current = get(&app, &board_path).await;
    ok(
        &app,
        "PATCH",
        &board_path,
        json!({"archived":true}),
        ver(&current),
    )
    .await;
    assert!(get(&app, &path).await["archivedAt"].is_null());
    for (method, suffix, body) in [
        ("PATCH", "", json!({"title":"wrong"})),
        ("DELETE", "", json!({})),
        ("POST", "/archive", json!({"archived":true})),
        ("POST", "/move", json!({"statusId":id(second)})),
    ] {
        assert_eq!(
            request(
                &app,
                method,
                &format!("{path}{suffix}"),
                body,
                ver(&restored)
            )
            .await
            .1["code"],
            "archived_resource"
        );
    }
}
