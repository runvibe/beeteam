mod support;
use serde_json::json;
use support::*;
use uuid::Uuid;

#[tokio::test]
async fn column_pages_interleave_kinds_and_keep_task_metrics() {
    let app = app().await;
    let agent = ok(
        &app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Author"}),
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
    let base = format!("/api/v2/boards/{}", id(&board));
    let column = id(&board["statuses"][0]);
    let scope = test_project_scope();
    let mut notes = vec![];
    let mut tasks = vec![];
    for index in 0..25 {
        let title = format!("Literal_% {index}");
        let note = ok(
            &app,
            "POST",
            &format!("{base}/notes"),
            json!({"statusId":column,"title":title,"content":"# Simple **text**"}),
            None,
        )
        .await;
        notes.push(note);
        let task=ok(&app,"POST",&format!("{base}/tasks"),json!({"statusId":column,"title":title,"authorAgentId":id(&agent),"executorAgentId":id(&agent),"workScope":scope,"coordinationContext":manual()}),None).await;
        tasks.push(task);
    }
    let path = format!("{base}/cards?statusId={column}");
    let first = get(&app, &path).await;
    assert_eq!(
        (first["taskTotal"].as_i64(), first["noteTotal"].as_i64()),
        (Some(25), Some(25))
    );
    assert_eq!(first["items"][0]["note"]["excerpt"], "Simple text");
    assert_eq!(first["nextOffset"], 20);
    let crossing = get(&app, &format!("{path}&offset=20&title=literal_%25")).await;
    assert_eq!(crossing["total"], 50);
    assert_eq!(crossing["items"][4]["note"]["id"], notes[12]["id"]);
    assert_eq!(crossing["items"][5]["task"], tasks[12]);
    let tail = get(&app, &format!("{path}&offset=40")).await;
    assert_eq!(tail["items"].as_array().unwrap().len(), 10);
    assert!(tail["nextOffset"].is_null());
    let all = [&first, &crossing, &tail]
        .into_iter()
        .flat_map(|page| page["items"].as_array().unwrap())
        .map(|card| card[card["kind"].as_str().unwrap()]["id"].clone())
        .collect::<Vec<_>>();
    let expected = notes
        .iter()
        .zip(&tasks)
        .flat_map(|(note, task)| [note["id"].clone(), task["id"].clone()])
        .collect::<Vec<_>>();
    assert_eq!(all, expected);
    let empty = get(&app, &format!("{path}&offset=100")).await;
    assert_eq!(empty["total"], 50);
    assert!(empty["items"].as_array().unwrap().is_empty());
    for filter in [
        format!("executorAgentId={}", id(&agent)),
        "blocked=false".into(),
        "kind=task".into(),
    ] {
        let page = get(&app, &format!("{path}&{filter}")).await;
        assert_eq!(page["noteTotal"], 0);
        assert_eq!(page["total"], 25);
    }
    let none = get(
        &app,
        &format!("{path}&updatedFrom=2100-01-01T00%3A00%3A00Z"),
    )
    .await;
    assert_eq!(none["total"], 0);
    let note_path = format!("/api/v2/notes/{}", id(&notes[24]));
    ok(
        &app,
        "POST",
        &format!("{note_path}/move"),
        json!({"statusId":column,"beforeNoteId":id(&notes[0])}),
        ver(&notes[24]),
    )
    .await;
    let moved = get(&app, &format!("{path}&kind=note")).await;
    assert_eq!(moved["items"][0]["note"]["id"], notes[24]["id"]);
    assert_eq!(moved["taskTotal"], 0);
    assert_eq!(
        get(&app, &format!("/api/v2/tasks/{}", id(&tasks[0]))).await,
        tasks[0]
    );
    let legacy = get(&app, &format!("{base}/view")).await;
    assert_eq!(legacy["columns"][0]["total"], 25);
    assert!(legacy["columns"][0]["tasks"][0].get("kind").is_none());
    assert_eq!(
        request(
            &app,
            "GET",
            &format!("{base}/cards?statusId={}", Uuid::now_v7()),
            json!({}),
            None
        )
        .await
        .0,
        404
    );
}
