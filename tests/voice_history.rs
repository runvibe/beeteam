mod managed_fixture;
mod support;
use beeteam::{
    config::CorsConfig,
    dto::{
        backend::{Command, Failure},
        voice::*,
    },
    repositories::contracts::{RepositoryFuture, ResourceStore, UnitOfWork, VoiceProvider},
    services::{managed_agents::ManagedAgentService, voice::VoiceService},
};
use managed_fixture::*;
use serde_json::json;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc, Mutex,
};
use support::*;
use uuid::Uuid;

fn transcript(cursor: u64, role: &str, content: &str) -> VoiceEvent {
    VoiceEvent {
        cursor,
        r#type: "transcript".into(),
        call_id: None,
        content: Some(content.into()),
        role: Some(role.into()),
    }
}
struct Stream {
    events: Vec<VoiceEvent>,
    cursor: u64,
    acknowledgements: Vec<u64>,
    stopped: bool,
}
struct FakeVoice {
    closed: tokio::sync::Notify,
    fail_stop: AtomicBool,
    fail_start: AtomicBool,
    stream: Mutex<Stream>,
    starts: AtomicUsize,
    choices: Mutex<Vec<Option<String>>>,
    discoveries: AtomicUsize,
}
impl FakeVoice {
    fn new() -> Self {
        Self {
            stream: Mutex::new(Stream {
                events: vec![
                    transcript(1, "user", "Tell me about this project"),
                    transcript(2, "assistant", "We can discuss its design"),
                ],
                cursor: 2,
                acknowledgements: vec![],
                stopped: false,
            }),
            closed: tokio::sync::Notify::new(),
            fail_stop: AtomicBool::new(false),
            fail_start: AtomicBool::new(false),
            starts: AtomicUsize::new(0),
            choices: Mutex::new(vec![]),
            discoveries: AtomicUsize::new(0),
        }
    }
}
impl VoiceProvider for FakeVoice {
    fn wait_closed(&self, _id: String) -> RepositoryFuture<'_, ()> {
        Box::pin(async move {
            self.closed.notified().await;
            Ok(())
        })
    }
    fn voices(&self) -> RepositoryFuture<'_, Vec<String>> {
        Box::pin(async move {
            self.discoveries.fetch_add(1, Ordering::SeqCst);
            Ok(vec!["marin".into(), "cedar".into()])
        })
    }
    fn start(
        &self,
        _sdp: String,
        _instructions: String,
        voice: Option<String>,
    ) -> RepositoryFuture<'_, VoiceConnection> {
        Box::pin(async move {
            if self.fail_start.swap(false, Ordering::SeqCst) {
                return Err(Failure::new("voice_unavailable", "Known start failure"));
            }
            self.starts.fetch_add(1, Ordering::SeqCst);
            self.choices.lock().unwrap().push(voice);
            Ok(VoiceConnection {
                id: "test-voice-session".into(),
                sdp: "answer".into(),
            })
        })
    }
    fn events(&self, _id: String, after: u64) -> RepositoryFuture<'_, VoiceEvents> {
        Box::pin(async move {
            let mut stream = self.stream.lock().unwrap();
            stream.acknowledgements.push(after);
            stream.events.retain(|event| event.cursor > after);
            Ok(VoiceEvents {
                events: stream.events.clone(),
                cursor: stream.cursor,
            })
        })
    }
    fn result(&self, _id: String, _call_id: String, _content: String) -> RepositoryFuture<'_, ()> {
        Box::pin(async { Ok(()) })
    }
    fn context(&self, _id: String, _content: String) -> RepositoryFuture<'_, ()> {
        Box::pin(async { Ok(()) })
    }
    fn stop(&self, _id: String) -> RepositoryFuture<'_, ()> {
        Box::pin(async move {
            if self.fail_stop.load(Ordering::SeqCst) {
                return Err(Failure::new("voice_unavailable", "Uncertain stop"));
            }
            let mut stream = self.stream.lock().unwrap();
            if !stream.stopped {
                stream.cursor += 1;
                let cursor = stream.cursor;
                stream
                    .events
                    .push(transcript(cursor, "assistant", "Goodbye"));
                stream.stopped = true;
            }
            Ok(())
        })
    }
}
struct FailingStore {
    inner: Arc<dyn ResourceStore>,
    fail_next: AtomicBool,
}
impl ResourceStore for FailingStore {
    fn resolve_slug<'a>(
        &'a self,
        table: &'static str,
        slug: &'a str,
    ) -> RepositoryFuture<'a, (Uuid, String)> {
        self.inner.resolve_slug(table, slug)
    }
    fn begin(&self) -> RepositoryFuture<'_, UnitOfWork> {
        Box::pin(async move {
            if self.fail_next.swap(false, Ordering::SeqCst) {
                return Err(Failure::new(
                    "storage_unavailable",
                    "Injected storage failure",
                ));
            }
            self.inner.begin().await
        })
    }
    fn read<'a>(&'a self, command: &'a Command) -> RepositoryFuture<'a, UnitOfWork> {
        self.inner.read(command)
    }
}
struct Fixture {
    app: axum::Router,
    voice: VoiceService,
    managed: ManagedAgentService,
    fake: Arc<FakeVoice>,
    store: Arc<FailingStore>,
    agent: Uuid,
    team: Uuid,
}
async fn setup() -> Fixture {
    let (app, agent, team, provider, db) =
        fixture_with_repo(CorsConfig::Permissive, CorsConfig::Permissive).await;
    let store = Arc::new(FailingStore {
        inner: db.stores().0,
        fail_next: AtomicBool::new(false),
    });
    let managed =
        ManagedAgentService::new(store.clone()).with_provider(provider, "isolated".into());
    let fake = Arc::new(FakeVoice::new());
    let voice = VoiceService::new(fake.clone(), managed.clone());
    Fixture {
        app,
        voice,
        managed,
        fake,
        store,
        agent: Uuid::parse_str(id(&agent)).unwrap(),
        team: Uuid::parse_str(id(&team)).unwrap(),
    }
}
impl Fixture {
    fn start(&self, conversation: Option<Uuid>) -> StartVoice {
        StartVoice {
            sdp: "offer".into(),
            voice: None,
            agent_id: self.agent,
            team_id: Some(self.team),
            conversation_id: conversation,
        }
    }
    async fn messages(&self, conversation: Uuid) -> serde_json::Value {
        get(
            &self.app,
            &format!("/api/v2/agent-conversations/{conversation}/messages"),
        )
        .await
    }
}

#[tokio::test]
async fn both_speakers_are_durable_idempotent_history_without_execution() {
    let fixture = setup().await;
    let session = fixture.voice.create(fixture.start(None)).await.unwrap();
    assert!(fixture.messages(session.conversation_id).await["items"]
        .as_array()
        .unwrap()
        .is_empty());
    let (first, repeated) = tokio::join!(
        fixture.voice.events(session.id.clone(), 0),
        fixture.voice.events(session.id.clone(), 0)
    );
    assert_eq!(first.unwrap().events.len(), 2);
    assert_eq!(repeated.unwrap().events.len(), 2);
    let messages = fixture.messages(session.conversation_id).await;
    let items = messages["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["role"], "requester");
    assert_eq!(items[1]["role"], "agent");
    for message in items {
        assert_eq!(message["source"], "voice");
        assert!(message["requestId"].is_null());
        assert!(message.get("voiceSessionId").is_none());
    }
    let requests = get(
        &fixture.app,
        &format!("/api/v2/agents/{}/requests", fixture.agent),
    )
    .await;
    assert!(requests["items"].as_array().unwrap().is_empty());
    fixture
        .managed
        .persist_voice_transcripts(
            session.conversation_id,
            &session.id,
            &[
                transcript(1, "user", "Tell me about this project"),
                transcript(2, "assistant", "We can discuss its design"),
            ],
        )
        .await
        .unwrap();
    assert_eq!(
        fixture.messages(session.conversation_id).await["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let fresh = VoiceService::new(Arc::new(FakeVoice::new()), fixture.managed.clone());
    let resumed = fresh
        .create(fixture.start(Some(session.conversation_id)))
        .await
        .unwrap();
    assert_eq!(resumed.conversation_id, session.conversation_id);
    assert_eq!(
        fixture.messages(resumed.conversation_id).await["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn storage_failure_never_acknowledges_uncommitted_provider_events() {
    let fixture = setup().await;
    let session = fixture.voice.create(fixture.start(None)).await.unwrap();
    fixture.store.fail_next.store(true, Ordering::SeqCst);
    assert!(fixture.voice.events(session.id.clone(), 0).await.is_err());
    assert!(fixture.messages(session.conversation_id).await["items"]
        .as_array()
        .unwrap()
        .is_empty());
    assert_eq!(
        fixture
            .voice
            .events(session.id.clone(), 0)
            .await
            .unwrap()
            .events
            .len(),
        2
    );
    assert_eq!(
        fixture.fake.stream.lock().unwrap().acknowledgements,
        vec![0, 0]
    );
    assert!(fixture
        .voice
        .events(session.id.clone(), 9999)
        .await
        .is_err());
    assert_eq!(
        fixture.messages(session.conversation_id).await["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn stop_persists_buffered_final_speech_and_is_retryable() {
    let fixture = setup().await;
    let session = fixture.voice.create(fixture.start(None)).await.unwrap();
    fixture.store.fail_next.store(true, Ordering::SeqCst);
    fixture.voice.stop(session.id.clone()).await.unwrap();
    fixture.voice.stop(session.id.clone()).await.unwrap();
    let messages = fixture.messages(session.conversation_id).await;
    assert_eq!(messages["items"].as_array().unwrap().len(), 3);
    assert_eq!(messages["items"][2]["content"], "Goodbye");
}

#[tokio::test]
async fn wrong_agent_context_is_rejected_before_provider_start() {
    let fixture = setup().await;
    let session = fixture.voice.create(fixture.start(None)).await.unwrap();
    let other = ok(
        &fixture.app,
        "POST",
        "/api/v2/agents",
        json!({"name":"Other"}),
        None,
    )
    .await;
    let mut body = fixture.start(Some(session.conversation_id));
    body.agent_id = Uuid::parse_str(id(&other)).unwrap();
    assert!(fixture.voice.create(body).await.is_err());
    assert_eq!(fixture.fake.starts.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn available_voice_names_are_discovered_without_starting_conversation() {
    let fixture = setup().await;
    let options = fixture.voice.voices().await.unwrap();
    assert!(options.default_voice.is_none());
    assert_eq!(options.voices[0].id, "marin");
    assert_eq!(options.voices[0].name, "Marin");
    assert_eq!(fixture.fake.starts.load(Ordering::SeqCst), 0);
    let conversations = get(
        &fixture.app,
        &format!("/api/v2/agents/{}/conversations", fixture.agent),
    )
    .await;
    assert!(conversations["items"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn unavailable_voice_is_rejected_before_conversation_is_created() {
    let fixture = setup().await;
    let mut body = fixture.start(None);
    body.voice = Some("unavailable-choice".into());
    assert_eq!(
        fixture.voice.create(body).await.err().unwrap().code,
        "invalid_request"
    );
    assert_eq!(fixture.fake.starts.load(Ordering::SeqCst), 0);
    let conversations = get(
        &fixture.app,
        &format!("/api/v2/agents/{}/conversations", fixture.agent),
    )
    .await;
    assert!(conversations["items"].as_array().unwrap().is_empty());
}

#[tokio::test]
async fn explicit_voice_reaches_provider_and_default_skips_discovery() {
    let fixture = setup().await;
    fixture.voice.create(fixture.start(None)).await.unwrap();
    assert_eq!(fixture.fake.discoveries.load(Ordering::SeqCst), 0);
    assert_eq!(*fixture.fake.choices.lock().unwrap(), vec![None]);
    let mut body = fixture.start(None);
    body.voice = Some("cedar".into());
    fixture.voice.create(body).await.unwrap();
    assert_eq!(
        *fixture.fake.choices.lock().unwrap(),
        vec![None, Some("cedar".into())]
    );
}

#[tokio::test]
async fn active_voice_blocks_lifecycle_until_final_flush() {
    let f = setup().await;
    let session = f
        .voice
        .create(StartVoice {
            agent_id: f.agent,
            team_id: Some(f.team),
            conversation_id: None,
            voice: None,
            sdp: "offer".into(),
        })
        .await
        .unwrap();
    let cid = session.conversation_id;
    let mut read = beeteam::services::managed_agents::command("conversation");
    read.params.insert("conversationId".into(), cid.to_string());
    let row = f.managed.read(read.clone()).await.unwrap();
    let mut cmd = beeteam::services::managed_agents::command("archive-conversation");
    cmd.params = read.params.clone();
    cmd.expected_version = row["version"].as_i64();
    cmd.idempotency_key = Some(Uuid::new_v4());
    let error = f.managed.write(cmd.clone(), "mcp").await.unwrap_err();
    assert_eq!(error.code, "conversation_busy");
    f.voice.stop(session.id.clone()).await.unwrap();
    let row = f.managed.read(read).await.unwrap();
    cmd.expected_version = row["version"].as_i64();
    let out = f.managed.write(cmd, "mcp").await.unwrap();
    assert!(out["archivedAt"].is_string());
}

async fn lifecycle(
    f: &Fixture,
    cid: Uuid,
    action: &str,
) -> beeteam::dto::backend::Result<serde_json::Value> {
    let mut read = beeteam::services::managed_agents::command("conversation");
    read.params.insert("conversationId".into(), cid.to_string());
    let row = f.managed.read(read.clone()).await?;
    let mut cmd = beeteam::services::managed_agents::command(action);
    cmd.params = read.params;
    cmd.expected_version = row["version"].as_i64();
    cmd.idempotency_key = Some(Uuid::new_v4());
    f.managed.write(cmd, "mcp").await
}
#[tokio::test]
async fn deleted_conversation_hides_cached_voice_events() {
    let f = setup().await;
    let session = f.voice.create(f.start(None)).await.unwrap();
    f.voice.stop(session.id.clone()).await.unwrap();
    lifecycle(&f, session.conversation_id, "archive-conversation")
        .await
        .unwrap();
    lifecycle(&f, session.conversation_id, "delete-conversation")
        .await
        .unwrap();
    assert_eq!(
        f.voice.events(session.id, 0).await.err().unwrap().code,
        "not_found"
    );
}

#[tokio::test]
async fn disconnected_voice_is_flushed_without_a_browser_and_failed_stop_stays_reserved() {
    let f = setup().await;
    let session = f.voice.create(f.start(None)).await.unwrap();
    f.fake.fail_stop.store(true, Ordering::SeqCst);
    assert!(f.voice.stop(session.id.clone()).await.is_err());
    assert_eq!(
        lifecycle(&f, session.conversation_id, "archive-conversation")
            .await
            .unwrap_err()
            .code,
        "conversation_busy"
    );
    f.fake.fail_stop.store(false, Ordering::SeqCst);
    f.fake.closed.notify_one();
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if lifecycle(&f, session.conversation_id, "archive-conversation")
                .await
                .is_ok()
            {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("completed voice must flush and release without browser polling");
    assert_eq!(
        f.messages(session.conversation_id).await["items"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
}

#[tokio::test]
async fn voice_start_archive_race_and_failed_start_preserve_serial_order() {
    let f = setup().await;
    let first = f.voice.create(f.start(None)).await.unwrap();
    f.voice.stop(first.id.clone()).await.unwrap();
    let (voice, archive) = tokio::join!(
        f.voice.create(f.start(Some(first.conversation_id))),
        lifecycle(&f, first.conversation_id, "archive-conversation")
    );
    match (voice, archive) {
        (Ok(session), Err(error)) => {
            assert!(matches!(
                error.code.as_str(),
                "conversation_busy" | "version_conflict"
            ));
            f.voice.stop(session.id).await.unwrap();
        }
        (Err(error), Ok(_)) => {
            assert_eq!(error.code, "conversation_archived");
            lifecycle(&f, first.conversation_id, "restore-conversation")
                .await
                .unwrap();
        }
        _ => panic!("voice start and archive must not both succeed"),
    }
    f.fake.fail_start.store(true, Ordering::SeqCst);
    assert!(f
        .voice
        .create(f.start(Some(first.conversation_id)))
        .await
        .is_err());
    lifecycle(&f, first.conversation_id, "archive-conversation")
        .await
        .unwrap();
    let restarted = VoiceService::new(f.fake.clone(), f.managed.clone());
    assert_eq!(
        restarted.events(first.id, 0).await.err().unwrap().code,
        "not_found"
    );
}
