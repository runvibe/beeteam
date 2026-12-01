//! Persistence and integration-facing structs live here.

pub mod database;
pub mod resources;

pub mod changes;

mod board_cards;
pub mod chat_tools;
pub mod codex_access;
pub mod codex_integrated;
pub mod codex_mcp_scope;
pub mod codex_session;
pub mod contracts;
mod errors;
pub mod integrated_provider;
pub mod records;
pub mod session_dispatch_lease;
mod task_order;

mod leader_chat_reads;
pub mod query;
mod reads;

pub mod sqlite;

pub mod frontend;
pub mod transfer;

mod agent_activity;
mod participants;

mod overview;
mod usage;

mod tracking;

pub mod local_git;
pub mod local_projects;
pub mod project_discovery;

mod managed_agent_reads;

mod agent_output;
pub mod agent_workspace;

pub mod voice;

pub mod board_preferences;
pub mod installation;
pub mod local_drafts;

pub mod local_draft_blobs;
mod local_draft_blob_contract;
