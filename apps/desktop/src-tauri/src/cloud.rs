//! PewterDesk Cloud: the hosted store for the trading plan, playbooks, the
//! journal and trade notes (`docs/adr/0004-hosted-journal.md`), on Supabase
//! (Postgres behind PostgREST, its Auth, its Storage), reached from Rust only.
//!
//! Not a venue and not on the signing surface. What goes up is what the
//! trader wrote and the figures of trades the venue already reported - never
//! key material, a signature, a signed payload or a keychain reference. The
//! store's own Row Level Security keeps every row to the user who wrote it
//! (`supabase/migrations/`).
//!
//! - One fixed project, set when the app is built (`PEWTERDESK_CLOUD_URL`,
//!   https only, and its public anon key `PEWTERDESK_CLOUD_KEY`). A build
//!   without them has no cloud and says so; nothing is sent anywhere else,
//!   and no redirect is followed.
//! - Sign-in is a code sent by email (`cloud_send_code`, `cloud_verify`). The
//!   session's refresh token is kept in the keychain (`cloud:session`) and
//!   never returned; the access token lives in memory only. The page sees
//!   the signed-in email and nothing else of the session.
//! - The page names a collection (a fixed set, each one table) and Rust builds
//!   every request: the filters are typed and checked, the bodies capped.
//! - Attachments are PNG or JPEG images (checked), stored under the user's
//!   own id with a name Rust picks.
//! - PewterDesk AI's chats (`ai_chats`) have commands of their own: a chat
//!   is named by the app's own key (checked), its parts are capped as the
//!   table's checks are, and only its own columns are sent. The list reads
//!   each chat's `meta` alone.
//! - The Backtest page's last run of each strategy (`backtest_runs`) has
//!   commands of its own: named by the strategy's key (checked), the run
//!   capped, read one strategy at a time.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;
use zeroize::Zeroizing;

use pewterdesk_core::{CandleInterval, KeySource, VenueId};

use crate::keychain::{self, KeychainKeySource};

/// The keychain entry holding the session's refresh token.
const SESSION_ACCOUNT: &str = "cloud:session";
const TIMEOUT: Duration = Duration::from_secs(20);
/// One record's `data`, as the table's own check allows.
const MAX_RECORD: usize = 256 * 1024;
/// A list read: a few thousand records at most.
const MAX_LIST: usize = 24 * 1024 * 1024;
const MAX_ROWS: usize = 5000;
/// An attachment, as the storage bucket allows.
const MAX_IMAGE: usize = 5 * 1024 * 1024;
/// Refreshed this long before the access token runs out.
const REFRESH_MARGIN: Duration = Duration::from_secs(90);
const BUCKET: &str = "journal";

const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
const JPEG_SIGNATURE: [u8; 3] = [0xFF, 0xD8, 0xFF];

/// Crosses IPC: never carries a token or key, only what went wrong.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "detail", rename_all = "camelCase")]
pub enum CloudError {
    /// This build has no cloud project.
    NotConfigured,
    /// No session, or it ended: sign in again.
    SignedOut,
    /// The request is malformed; nothing was sent.
    Invalid(&'static str),
    /// The store refused it; the detail is its own message, bounded.
    Rejected(String),
    Network(String),
}

#[derive(Clone)]
struct Config {
    /// The project's address, without a trailing slash.
    url: String,
    anon_key: String,
}

impl Config {
    fn from_build() -> Option<Self> {
        let url = option_env!("PEWTERDESK_CLOUD_URL")?
            .trim()
            .trim_end_matches('/');
        let anon_key = option_env!("PEWTERDESK_CLOUD_KEY")?.trim();
        Self::checked(url, anon_key)
    }

    /// An https address with a host and no path, query or credentials, and a
    /// key that's plain text.
    fn checked(url: &str, anon_key: &str) -> Option<Self> {
        let host = url.strip_prefix("https://")?;
        let valid_host = !host.is_empty()
            && host.len() <= 253
            && host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b':'));
        let valid_key = !anon_key.is_empty()
            && anon_key.len() <= 4096
            && anon_key.bytes().all(|b| b.is_ascii_graphic());
        (valid_host && valid_key).then(|| Self {
            url: url.to_owned(),
            anon_key: anon_key.to_owned(),
        })
    }
}

struct Session {
    access: Zeroizing<String>,
    expires: Instant,
    user_id: String,
    email: String,
}

pub struct CloudState {
    http: reqwest::Client,
    config: Option<Config>,
    /// Held across a refresh, so two calls don't both rotate the token.
    session: tokio::sync::Mutex<Option<Session>>,
}

impl CloudState {
    pub fn new() -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .connect_timeout(pewterdesk_net::CONNECT_TIMEOUT)
            .timeout(TIMEOUT)
            .gzip(true)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            http,
            config: Config::from_build(),
            session: tokio::sync::Mutex::new(None),
        })
    }

    fn config(&self) -> Result<&Config, CloudError> {
        self.config.as_ref().ok_or(CloudError::NotConfigured)
    }

    /// A valid access token and whose it is, refreshing it from the
    /// keychain's refresh token when it's missing or about to run out.
    async fn access(&self) -> Result<(Zeroizing<String>, String), CloudError> {
        let config = self.config()?;
        let mut session = self.session.lock().await;
        if let Some(s) = session.as_ref() {
            if s.expires > Instant::now() + REFRESH_MARGIN {
                return Ok((s.access.clone(), s.user_id.clone()));
            }
        }
        let refresh = match KeychainKeySource.key(SESSION_ACCOUNT).await {
            Ok(token) if !token.is_empty() => token,
            _ => {
                *session = None;
                return Err(CloudError::SignedOut);
            }
        };
        let body = serde_json::json!({ "refresh_token": refresh.as_str() });
        let url = format!("{}/auth/v1/token?grant_type=refresh_token", config.url);
        let response = self
            .http
            .post(url)
            .header("apikey", &config.anon_key)
            .json(&body)
            .send()
            .await
            .map_err(network)?;
        let status = response.status().as_u16();
        let bytes = read_capped(response, 64 * 1024).await?;
        if status == 400 || status == 401 || status == 403 {
            // The refresh token was revoked or already used: signed out.
            *session = None;
            let _ = keychain::delete_key(SESSION_ACCOUNT.to_owned()).await;
            return Err(CloudError::SignedOut);
        }
        if status != 200 {
            return Err(rejected(status, &bytes));
        }
        let fresh = adopt(&bytes).await?;
        let out = (fresh.access.clone(), fresh.user_id.clone());
        *session = Some(fresh);
        Ok(out)
    }

    fn request(
        &self,
        method: reqwest::Method,
        path: &str,
        access: &str,
    ) -> Result<reqwest::RequestBuilder, CloudError> {
        let config = self.config()?;
        Ok(self
            .http
            .request(method, format!("{}{path}", config.url))
            .header("apikey", &config.anon_key)
            .bearer_auth(access))
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: String,
    user: TokenUser,
}

#[derive(Deserialize)]
struct TokenUser {
    id: String,
    #[serde(default)]
    email: Option<String>,
}

/// Takes a token response: the refresh token into the keychain (Supabase
/// rotates it on every use), the rest into memory.
async fn adopt(bytes: &[u8]) -> Result<Session, CloudError> {
    let token: TokenResponse = serde_json::from_slice(bytes)
        .map_err(|_| CloudError::Rejected("the sign-in answer couldn't be read".into()))?;
    let refresh = Zeroizing::new(token.refresh_token);
    if !is_uuid(&token.user.id) || refresh.is_empty() || token.access_token.is_empty() {
        return Err(CloudError::Rejected(
            "the sign-in answer couldn't be read".into(),
        ));
    }
    keychain::store_key(SESSION_ACCOUNT.to_owned(), refresh)
        .await
        .map_err(|_| CloudError::Rejected("the session couldn't be kept in the keychain".into()))?;
    Ok(Session {
        access: Zeroizing::new(token.access_token),
        expires: Instant::now() + Duration::from_secs(token.expires_in.clamp(60, 7 * 24 * 3600)),
        user_id: token.user.id,
        email: bounded(&token.user.email.unwrap_or_default(), 320),
    })
}

fn network(e: reqwest::Error) -> CloudError {
    CloudError::Network(if e.is_timeout() {
        "the cloud didn't answer in time".into()
    } else {
        "the cloud couldn't be reached".into()
    })
}

/// The store's own words for a refusal, as plain bounded text.
fn rejected(status: u16, bytes: &[u8]) -> CloudError {
    let json: Option<Value> = serde_json::from_slice(bytes).ok();
    let message = json
        .as_ref()
        .and_then(|v| {
            ["msg", "message", "error_description", "error"]
                .iter()
                .find_map(|k| v.get(*k).and_then(Value::as_str))
        })
        .map(|m| bounded(m, 200))
        .unwrap_or_else(|| format!("status {status}"));
    CloudError::Rejected(message)
}

/// Printable characters only, at most `max` of them.
fn bounded(text: &str, max: usize) -> String {
    text.chars().filter(|c| !c.is_control()).take(max).collect()
}

async fn read_capped(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, CloudError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network)? {
        if body.len() + chunk.len() > max {
            return Err(CloudError::Rejected("the answer was too large".into()));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

fn is_uuid(s: &str) -> bool {
    s.len() == 36
        && s.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

/// `YYYY-MM-DD`, a real-looking date.
fn is_day(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
        && matches!(s[5..7].parse::<u8>(), Ok(1..=12))
        && matches!(s[8..10].parse::<u8>(), Ok(1..=31))
}

/// An account key (`venue:address`, `paper:venue`) or a trade key: letters,
/// digits and a few separators.
fn is_key(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 200
        && s.bytes().all(|b| {
            b.is_ascii_alphanumeric() || matches!(b, b':' | b'-' | b'_' | b'.' | b'@' | b'/')
        })
}

fn is_email(s: &str) -> bool {
    let Some((local, domain)) = s.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && domain.contains('.')
        && s.len() <= 254
        && s.bytes().all(|b| b.is_ascii_graphic())
}

// ---- sign-in ---------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStatus {
    /// This build has a cloud project.
    configured: bool,
    /// The signed-in user's email, if signed in.
    email: Option<String>,
}

/// Whether this build has a cloud, and who is signed in (restoring the session
/// from the keychain if there is one).
#[tauri::command]
pub async fn cloud_status(state: State<'_, CloudState>) -> Result<CloudStatus, CloudError> {
    if state.config.is_none() {
        return Ok(CloudStatus {
            configured: false,
            email: None,
        });
    }
    match state.access().await {
        Ok(_) => {
            let session = state.session.lock().await;
            Ok(CloudStatus {
                configured: true,
                email: session.as_ref().map(|s| s.email.clone()),
            })
        }
        Err(CloudError::SignedOut) => Ok(CloudStatus {
            configured: true,
            email: None,
        }),
        Err(e) => Err(e),
    }
}

/// Emails a one-time sign-in code (creating the account on first use).
#[tauri::command]
pub async fn cloud_send_code(
    state: State<'_, CloudState>,
    email: String,
) -> Result<(), CloudError> {
    let config = state.config()?;
    let email = email.trim().to_lowercase();
    if !is_email(&email) {
        return Err(CloudError::Invalid("email"));
    }
    let response = state
        .http
        .post(format!("{}/auth/v1/otp", config.url))
        .header("apikey", &config.anon_key)
        .json(&serde_json::json!({ "email": email, "create_user": true }))
        .send()
        .await
        .map_err(network)?;
    let status = response.status().as_u16();
    let bytes = read_capped(response, 64 * 1024).await?;
    if status == 200 {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

/// Signs in with the code from the email; returns the signed-in email.
#[tauri::command]
pub async fn cloud_verify(
    state: State<'_, CloudState>,
    email: String,
    code: String,
) -> Result<String, CloudError> {
    let config = state.config()?;
    let email = email.trim().to_lowercase();
    let code = code.trim().to_owned();
    if !is_email(&email) {
        return Err(CloudError::Invalid("email"));
    }
    if !(6..=10).contains(&code.len()) || !code.bytes().all(|b| b.is_ascii_digit()) {
        return Err(CloudError::Invalid("code"));
    }
    let mut session = state.session.lock().await;
    let response = state
        .http
        .post(format!("{}/auth/v1/verify", config.url))
        .header("apikey", &config.anon_key)
        .json(&serde_json::json!({ "type": "email", "email": email, "token": code }))
        .send()
        .await
        .map_err(network)?;
    let status = response.status().as_u16();
    let bytes = read_capped(response, 64 * 1024).await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    let fresh = adopt(&bytes).await?;
    let email = fresh.email.clone();
    *session = Some(fresh);
    Ok(email)
}

/// Ends the session here and at the store; the keychain entry goes.
#[tauri::command]
pub async fn cloud_sign_out(state: State<'_, CloudState>) -> Result<(), CloudError> {
    let mut session = state.session.lock().await;
    if let (Some(s), Ok(config)) = (session.as_ref(), state.config()) {
        // Best effort: the token runs out on its own anyway.
        let _ = state
            .http
            .post(format!("{}/auth/v1/logout", config.url))
            .header("apikey", &config.anon_key)
            .bearer_auth(s.access.as_str())
            .send()
            .await;
    }
    *session = None;
    keychain::delete_key(SESSION_ACCOUNT.to_owned())
        .await
        .map_err(|_| {
            CloudError::Rejected("the session couldn't be removed from the keychain".into())
        })
}

// ---- records ---------------------------------------------------------------

/// The page's collections, each one table with its own columns.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Collection {
    Plans,
    Playbooks,
    JournalDays,
    TradeNotes,
    /// The Ideas page: a coin watched, the trader's thesis and key levels,
    /// thoughts as it plays out. Kept apart from the journal and trades.
    Ideas,
    /// The notes panel: the trader's own free-text notes, each an id and its
    /// text. Names no account or trade.
    Notes,
    /// The Backtest page's run history: each run of a strategy in brief (its
    /// figures, a thinned equity line, the settings it ran with), an id and
    /// its data. Market data and the engine's arithmetic: no account.
    BacktestHistory,
}

impl Collection {
    fn table(self) -> &'static str {
        match self {
            Self::Plans => "plans",
            Self::Playbooks => "playbooks",
            Self::JournalDays => "journal_days",
            Self::TradeNotes => "trade_notes",
            Self::Ideas => "ideas",
            Self::Notes => "notes",
            Self::BacktestHistory => "backtest_history",
        }
    }

    /// The unique key an upsert merges on: the record's natural key, so two
    /// machines writing the same day write one row.
    fn conflict(self) -> &'static str {
        match self {
            Self::Plans => "user_id,account_key",
            Self::Playbooks => "id",
            Self::JournalDays => "user_id,account_key,day",
            Self::TradeNotes => "user_id,account_key,trade_key",
            Self::Ideas => "id",
            Self::Notes => "id",
            Self::BacktestHistory => "id",
        }
    }

    fn has_account(self) -> bool {
        !matches!(
            self,
            Self::Playbooks | Self::Ideas | Self::Notes | Self::BacktestHistory
        )
    }

    fn has_day(self) -> bool {
        matches!(self, Self::JournalDays | Self::TradeNotes)
    }

    fn order(self) -> &'static str {
        if self.has_day() {
            "day.desc,updated_at.desc"
        } else {
            "updated_at.desc"
        }
    }
}

/// One record, as the page reads and writes it.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRecord {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(
        default,
        alias = "account_key",
        skip_serializing_if = "Option::is_none"
    )]
    pub account_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub day: Option<String>,
    #[serde(default, alias = "trade_key", skip_serializing_if = "Option::is_none")]
    pub trade_key: Option<String>,
    #[serde(
        default,
        alias = "playbook_id",
        skip_serializing_if = "Option::is_none"
    )]
    pub playbook_id: Option<String>,
    #[serde(default)]
    pub data: Value,
    #[serde(default, alias = "updated_at", skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

/// What a list may be narrowed to.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudQuery {
    account_key: Option<String>,
    /// Inclusive `YYYY-MM-DD` bounds on `day`.
    from: Option<String>,
    to: Option<String>,
    trade_key: Option<String>,
    playbook_id: Option<String>,
}

/// The query string for a list, every value checked first.
fn list_params(
    collection: Collection,
    query: &CloudQuery,
) -> Result<Vec<(String, String)>, CloudError> {
    let mut params = vec![
        ("select".to_owned(), "*".to_owned()),
        ("order".to_owned(), collection.order().to_owned()),
        ("limit".to_owned(), MAX_ROWS.to_string()),
    ];
    if let Some(account) = &query.account_key {
        if !collection.has_account() || !is_key(account) {
            return Err(CloudError::Invalid("account"));
        }
        params.push(("account_key".into(), format!("eq.{account}")));
    }
    for (bound, op) in [(&query.from, "gte"), (&query.to, "lte")] {
        if let Some(day) = bound {
            if !collection.has_day() || !is_day(day) {
                return Err(CloudError::Invalid("day"));
            }
            params.push(("day".into(), format!("{op}.{day}")));
        }
    }
    if let Some(trade) = &query.trade_key {
        if collection != Collection::TradeNotes || !is_key(trade) {
            return Err(CloudError::Invalid("trade"));
        }
        params.push(("trade_key".into(), format!("eq.{trade}")));
    }
    if let Some(playbook) = &query.playbook_id {
        if collection != Collection::TradeNotes || !is_uuid(playbook) {
            return Err(CloudError::Invalid("playbook"));
        }
        params.push(("playbook_id".into(), format!("eq.{playbook}")));
    }
    Ok(params)
}

/// The row an upsert sends: only the table's own columns, each checked.
/// `user_id` is never sent: the store fills it from the session.
fn row(collection: Collection, record: &CloudRecord) -> Result<Value, CloudError> {
    let mut row = serde_json::Map::new();
    match (&record.id, collection) {
        (Some(id), _) if !is_uuid(id) => return Err(CloudError::Invalid("id")),
        (
            Some(id),
            Collection::Playbooks
            | Collection::Ideas
            | Collection::Notes
            | Collection::BacktestHistory,
        ) => {
            row.insert("id".into(), Value::String(id.clone()));
        }
        (
            None,
            Collection::Playbooks
            | Collection::Ideas
            | Collection::Notes
            | Collection::BacktestHistory,
        ) => {
            return Err(CloudError::Invalid("id"));
        }
        _ => {}
    }
    if collection.has_account() {
        match &record.account_key {
            Some(a) if is_key(a) => row.insert("account_key".into(), Value::String(a.clone())),
            _ => return Err(CloudError::Invalid("account")),
        };
    }
    if collection.has_day() {
        match &record.day {
            Some(d) if is_day(d) => row.insert("day".into(), Value::String(d.clone())),
            _ => return Err(CloudError::Invalid("day")),
        };
    }
    if collection == Collection::TradeNotes {
        match &record.trade_key {
            Some(k) if is_key(k) => row.insert("trade_key".into(), Value::String(k.clone())),
            _ => return Err(CloudError::Invalid("trade")),
        };
        let playbook = match &record.playbook_id {
            Some(p) if is_uuid(p) => Value::String(p.clone()),
            Some(_) => return Err(CloudError::Invalid("playbook")),
            None => Value::Null,
        };
        row.insert("playbook_id".into(), playbook);
    }
    if !record.data.is_object() {
        return Err(CloudError::Invalid("data"));
    }
    let size = serde_json::to_vec(&record.data).map_or(usize::MAX, |b| b.len());
    if size > MAX_RECORD {
        return Err(CloudError::Invalid("too large"));
    }
    row.insert("data".into(), record.data.clone());
    Ok(Value::Object(row))
}

fn parse_rows(bytes: &[u8]) -> Result<Vec<CloudRecord>, CloudError> {
    serde_json::from_slice(bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))
}

/// A request with the session, signed out again if the store says so.
async fn send(
    state: &CloudState,
    build: impl Fn(&str) -> Result<reqwest::RequestBuilder, CloudError>,
    max: usize,
) -> Result<(u16, Vec<u8>), CloudError> {
    let (access, _) = state.access().await?;
    let response = build(access.as_str())?.send().await.map_err(network)?;
    let status = response.status().as_u16();
    let bytes = read_capped(response, max).await?;
    if status == 401 {
        // The access token was revoked early: drop it, and the next call
        // refreshes (or signs out).
        *state.session.lock().await = None;
        return Err(CloudError::SignedOut);
    }
    Ok((status, bytes))
}

#[tauri::command]
pub async fn cloud_list(
    state: State<'_, CloudState>,
    collection: Collection,
    query: Option<CloudQuery>,
) -> Result<Vec<CloudRecord>, CloudError> {
    let params = list_params(collection, &query.unwrap_or_default())?;
    let path = format!("/rest/v1/{}", collection.table());
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, &path, access)?
                .query(&params))
        },
        MAX_LIST,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    parse_rows(&bytes)
}

/// Writes one record whole (insert, or replace on its natural key); returns
/// it as stored.
#[tauri::command]
pub async fn cloud_put(
    state: State<'_, CloudState>,
    collection: Collection,
    record: CloudRecord,
) -> Result<CloudRecord, CloudError> {
    let body = row(collection, &record)?;
    let path = format!("/rest/v1/{}", collection.table());
    let conflict = [("on_conflict", collection.conflict())];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, &path, access)?
                .query(&conflict)
                .header(
                    "Prefer",
                    "resolution=merge-duplicates,return=representation",
                )
                .json(&body))
        },
        MAX_RECORD * 2,
    )
    .await?;
    if !(200..300).contains(&status) {
        return Err(rejected(status, &bytes));
    }
    parse_rows(&bytes)?
        .into_iter()
        .next()
        .ok_or_else(|| CloudError::Rejected("the record wasn't stored".into()))
}

#[tauri::command]
pub async fn cloud_delete(
    state: State<'_, CloudState>,
    collection: Collection,
    id: String,
) -> Result<(), CloudError> {
    if !is_uuid(&id) {
        return Err(CloudError::Invalid("id"));
    }
    let path = format!("/rest/v1/{}", collection.table());
    let filter = [("id", format!("eq.{id}"))];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::DELETE, &path, access)?
                .query(&filter))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

// ---- PewterDesk AI's chats ----------------------------------------------------

const AI_CHATS: &str = "/rest/v1/ai_chats";
/// As the table allows each part.
const MAX_AI_META: usize = 16 * 1024;
const MAX_AI_MESSAGES: usize = 2 * 1024 * 1024;
const MAX_AI_TRANSCRIPT: usize = 5 * 1024 * 1024;
const MAX_AI_CHATS: usize = 1000;

/// The app's own id for a chat: lowercase letters, digits and dashes.
fn is_chat_key(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn json_size(value: &Value) -> usize {
    serde_json::to_vec(value).map_or(usize::MAX, |b| b.len())
}

/// A chat in the list: what it shows, without its messages.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AiChatSummary {
    #[serde(rename(serialize = "key"), alias = "chat_key")]
    chat_key: String,
    meta: Value,
    #[serde(rename(serialize = "updatedAt"), alias = "updated_at")]
    updated_at: String,
}

/// A whole chat.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AiChatRecord {
    #[serde(rename(serialize = "key"), alias = "chat_key")]
    chat_key: String,
    meta: Value,
    messages: Value,
    #[serde(default)]
    transcript: Value,
}

/// What a write changes: `meta` always, the messages and the transcript
/// only when given (a rename sends neither).
#[derive(Clone, Debug, Deserialize)]
pub struct AiChatParts {
    meta: Value,
    #[serde(default)]
    messages: Option<Value>,
    #[serde(default)]
    transcript: Option<Value>,
}

/// The row a chat's write sends, every part checked. `user_id` is never
/// sent: the store fills it from the session.
fn ai_chat_row(key: &str, parts: &AiChatParts) -> Result<Value, CloudError> {
    if !is_chat_key(key) {
        return Err(CloudError::Invalid("chat"));
    }
    if !parts.meta.is_object() || json_size(&parts.meta) > MAX_AI_META {
        return Err(CloudError::Invalid("meta"));
    }
    let mut row = serde_json::Map::new();
    row.insert("chat_key".into(), Value::String(key.to_owned()));
    row.insert("meta".into(), parts.meta.clone());
    if let Some(messages) = &parts.messages {
        if !messages.is_array() || json_size(messages) > MAX_AI_MESSAGES {
            return Err(CloudError::Invalid("too large"));
        }
        row.insert("messages".into(), messages.clone());
    }
    if let Some(transcript) = &parts.transcript {
        if !(transcript.is_array() || transcript.is_null())
            || json_size(transcript) > MAX_AI_TRANSCRIPT
        {
            return Err(CloudError::Invalid("too large"));
        }
        row.insert("transcript".into(), transcript.clone());
    }
    Ok(Value::Object(row))
}

/// The signed-in user's chats, newest first: each one's `meta` only.
#[tauri::command]
pub async fn cloud_ai_chats(
    state: State<'_, CloudState>,
) -> Result<Vec<AiChatSummary>, CloudError> {
    let params = [
        ("select", "chat_key,meta,updated_at".to_owned()),
        ("order", "updated_at.desc".to_owned()),
        ("limit", MAX_AI_CHATS.to_string()),
    ];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, AI_CHATS, access)?
                .query(&params))
        },
        MAX_LIST,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))
}

/// One chat whole, for opening it or asking in it; `None` if it's gone.
#[tauri::command]
pub async fn cloud_ai_chat(
    state: State<'_, CloudState>,
    key: String,
) -> Result<Option<AiChatRecord>, CloudError> {
    if !is_chat_key(&key) {
        return Err(CloudError::Invalid("chat"));
    }
    let params = [
        ("select", "chat_key,meta,messages,transcript".to_owned()),
        ("chat_key", format!("eq.{key}")),
    ];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, AI_CHATS, access)?
                .query(&params))
        },
        MAX_AI_META + MAX_AI_MESSAGES + MAX_AI_TRANSCRIPT + 64 * 1024,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    let rows: Vec<AiChatRecord> = serde_json::from_slice(&bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))?;
    Ok(rows.into_iter().next())
}

/// Writes a chat: a new one, or the parts given of one already stored.
#[tauri::command]
pub async fn cloud_put_ai_chat(
    state: State<'_, CloudState>,
    key: String,
    parts: AiChatParts,
) -> Result<(), CloudError> {
    let body = ai_chat_row(&key, &parts)?;
    let conflict = [("on_conflict", "user_id,chat_key")];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, AI_CHATS, access)?
                .query(&conflict)
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .json(&body))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

#[tauri::command]
pub async fn cloud_delete_ai_chat(
    state: State<'_, CloudState>,
    key: String,
) -> Result<(), CloudError> {
    if !is_chat_key(&key) {
        return Err(CloudError::Invalid("chat"));
    }
    let filter = [("chat_key", format!("eq.{key}"))];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::DELETE, AI_CHATS, access)?
                .query(&filter))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

// ---- the Backtest page's last runs ----------------------------------------------

const BACKTEST_RUNS: &str = "/rest/v1/backtest_runs";
/// One run's parts, as the app sends them (compact JSON). The table's own
/// check is looser, as Postgres prints jsonb with spaces.
const MAX_BACKTEST_RUN: usize = 8 * 1024 * 1024;

/// A strategy's last backtest: when it ran, the strategy's version it ran,
/// and each market's result (candles, equity, trades: public market data
/// and the engine's arithmetic over it - no account, no key).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BacktestRunRecord {
    /// `at` to and from the page, `ran_at` in the table.
    #[serde(rename = "at", alias = "ran_at")]
    ran_at: i64,
    version: i64,
    parts: Value,
}

/// The row a run's write sends, every part checked. `user_id` is never
/// sent: the store fills it from the session.
fn backtest_run_row(key: &str, run: &BacktestRunRecord) -> Result<Value, CloudError> {
    if !is_chat_key(key) {
        return Err(CloudError::Invalid("strategy"));
    }
    if run.ran_at <= 0 || run.version < 0 {
        return Err(CloudError::Invalid("run"));
    }
    if !run.parts.is_array() {
        return Err(CloudError::Invalid("run"));
    }
    if json_size(&run.parts) > MAX_BACKTEST_RUN {
        return Err(CloudError::Invalid("too large"));
    }
    Ok(serde_json::json!({
        "strategy_key": key,
        "ran_at": run.ran_at,
        "version": run.version,
        "parts": run.parts,
    }))
}

/// A strategy's last run; `None` if none is kept.
#[tauri::command]
pub async fn cloud_backtest_run(
    state: State<'_, CloudState>,
    key: String,
) -> Result<Option<BacktestRunRecord>, CloudError> {
    if !is_chat_key(&key) {
        return Err(CloudError::Invalid("strategy"));
    }
    let params = [
        ("select", "ran_at,version,parts".to_owned()),
        ("strategy_key", format!("eq.{key}")),
    ];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, BACKTEST_RUNS, access)?
                .query(&params))
        },
        // Read back as Postgres prints it, spaces and all.
        MAX_BACKTEST_RUN * 2,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    let rows: Vec<BacktestRunRecord> = serde_json::from_slice(&bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))?;
    Ok(rows.into_iter().next())
}

/// Keeps a strategy's run, replacing the one before.
#[tauri::command]
pub async fn cloud_put_backtest_run(
    state: State<'_, CloudState>,
    key: String,
    run: BacktestRunRecord,
) -> Result<(), CloudError> {
    let body = backtest_run_row(&key, &run)?;
    let conflict = [("on_conflict", "user_id,strategy_key")];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, BACKTEST_RUNS, access)?
                .query(&conflict)
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .json(&body))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

#[tauri::command]
pub async fn cloud_delete_backtest_run(
    state: State<'_, CloudState>,
    key: String,
) -> Result<(), CloudError> {
    if !is_chat_key(&key) {
        return Err(CloudError::Invalid("strategy"));
    }
    let filter = [("strategy_key", format!("eq.{key}"))];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::DELETE, BACKTEST_RUNS, access)?
                .query(&filter))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

// ---- the notification centre's notifications ---------------------------------

const NOTIFICATIONS: &str = "/rest/v1/notifications";
/// As the table allows one.
const MAX_NOTE: usize = 8 * 1024;
/// The newest kept in the list the app reads, and in one write or delete.
const MAX_NOTES: usize = 500;
const MAX_NOTE_BATCH: usize = 200;

/// One notification: the app's own id for it, when it happened, and what the
/// centre shows (type, title, body, tone, venue, market, read).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NoteRecord {
    #[serde(rename(serialize = "key"), alias = "note_key")]
    key: String,
    at: i64,
    note: Value,
}

/// The row a notification's write sends, checked. `user_id` is never sent:
/// the store fills it from the session.
fn note_row(record: &NoteRecord) -> Result<Value, CloudError> {
    if !is_chat_key(&record.key) {
        return Err(CloudError::Invalid("notification"));
    }
    if record.at <= 0 {
        return Err(CloudError::Invalid("time"));
    }
    if !record.note.is_object() || json_size(&record.note) > MAX_NOTE {
        return Err(CloudError::Invalid("too large"));
    }
    Ok(serde_json::json!({
        "note_key": record.key,
        "at": record.at,
        "note": record.note,
    }))
}

/// The signed-in user's notifications, newest first.
#[tauri::command]
pub async fn cloud_notifications(
    state: State<'_, CloudState>,
) -> Result<Vec<NoteRecord>, CloudError> {
    let params = [
        ("select", "note_key,at,note".to_owned()),
        ("order", "at.desc".to_owned()),
        ("limit", MAX_NOTES.to_string()),
    ];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, NOTIFICATIONS, access)?
                .query(&params))
        },
        MAX_LIST,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))
}

/// Writes notifications, new ones or changed ones (read), as one batch.
#[tauri::command]
pub async fn cloud_put_notifications(
    state: State<'_, CloudState>,
    notes: Vec<NoteRecord>,
) -> Result<(), CloudError> {
    if notes.is_empty() {
        return Ok(());
    }
    if notes.len() > MAX_NOTE_BATCH {
        return Err(CloudError::Invalid("too many"));
    }
    let body = notes.iter().map(note_row).collect::<Result<Vec<_>, _>>()?;
    let conflict = [("on_conflict", "user_id,note_key")];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, NOTIFICATIONS, access)?
                .query(&conflict)
                .header("Prefer", "resolution=merge-duplicates,return=minimal")
                .json(&body))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

/// Deletes the notifications named, or with none named every one of the
/// signed-in user's (the centre's Clear). Row Level Security keeps either to
/// the user's own rows.
#[tauri::command]
pub async fn cloud_delete_notifications(
    state: State<'_, CloudState>,
    keys: Option<Vec<String>>,
) -> Result<(), CloudError> {
    let filter = match &keys {
        None => ("note_key", "not.is.null".to_owned()),
        Some(keys) => {
            if keys.is_empty() {
                return Ok(());
            }
            if keys.len() > MAX_NOTE_BATCH || !keys.iter().all(|k| is_chat_key(k)) {
                return Err(CloudError::Invalid("notification"));
            }
            ("note_key", format!("in.({})", keys.join(",")))
        }
    };
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::DELETE, NOTIFICATIONS, access)?
                .query(std::slice::from_ref(&filter)))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

// ---- attachments -----------------------------------------------------------

fn image_kind(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() <= 16 || bytes.len() > MAX_IMAGE {
        None
    } else if bytes.starts_with(&PNG_SIGNATURE) {
        Some(("image/png", "png"))
    } else if bytes.starts_with(&JPEG_SIGNATURE) {
        Some(("image/jpeg", "jpg"))
    } else {
        None
    }
}

/// `<user id>/<32 hex>.<png|jpg>`, and the user's own.
fn own_path(path: &str, user_id: &str) -> bool {
    let Some((owner, name)) = path.split_once('/') else {
        return false;
    };
    let Some((stem, ext)) = name.split_once('.') else {
        return false;
    };
    owner == user_id
        && stem.len() == 32
        && stem.bytes().all(|b| b.is_ascii_hexdigit())
        && matches!(ext, "png" | "jpg")
}

/// Stores the image in the request body; returns its path, for a record's
/// `data` to name.
#[tauri::command]
pub async fn cloud_upload(
    state: State<'_, CloudState>,
    request: Request<'_>,
) -> Result<String, CloudError> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(CloudError::Invalid("image"));
    };
    let (mime, ext) = image_kind(bytes).ok_or(CloudError::Invalid("image"))?;
    let (_, user_id) = state.access().await?;
    let mut random = [0u8; 16];
    getrandom::getrandom(&mut random).map_err(|_| CloudError::Invalid("random"))?;
    let stem: String = random.iter().map(|b| format!("{b:02x}")).collect();
    let path = format!("{user_id}/{stem}.{ext}");
    let url = format!("/storage/v1/object/{BUCKET}/{path}");
    let body = bytes.clone();
    let (status, answer) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, &url, access)?
                .header("Content-Type", mime)
                .body(body.clone()))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(path)
    } else {
        Err(rejected(status, &answer))
    }
}

/// An attachment's bytes, for the page to show.
#[tauri::command]
pub async fn cloud_attachment(
    state: State<'_, CloudState>,
    path: String,
) -> Result<Response, CloudError> {
    let (_, user_id) = state.access().await?;
    if !own_path(&path, &user_id) {
        return Err(CloudError::Invalid("path"));
    }
    let url = format!("/storage/v1/object/authenticated/{BUCKET}/{path}");
    let (status, bytes) = send(
        &state,
        |access| state.request(reqwest::Method::GET, &url, access),
        MAX_IMAGE,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    if image_kind(&bytes).is_none() {
        return Err(CloudError::Rejected("that isn't an image".into()));
    }
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn cloud_remove_attachment(
    state: State<'_, CloudState>,
    path: String,
) -> Result<(), CloudError> {
    let (_, user_id) = state.access().await?;
    if !own_path(&path, &user_id) {
        return Err(CloudError::Invalid("path"));
    }
    let url = format!("/storage/v1/object/{BUCKET}/{path}");
    let (status, bytes) = send(
        &state,
        |access| state.request(reqwest::Method::DELETE, &url, access),
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

// ---- shared charts --------------------------------------------------------------
//
// A picture of a chart, with its drawings, that anyone with the link can see
// (`supabase/migrations/20261209000000_shares.sql`). Rust picks the id, checks
// the picture is a PNG and every label it's given, writes the row, then the
// image; the page names nothing else. The link is on the landing site, which
// reads the share by its id alone.

const SHARES: &str = "/rest/v1/shares";
const SHARE_BUCKET: &str = "shares";
/// Where a share's page is: the landing site serves `/x/<id>`.
const SHARE_SITE: &str = "https://pewterdesk.vercel.app";
const SHARE_ID_LEN: usize = 10;
/// The newest kept in the list the app reads.
const MAX_SHARES: usize = 200;
const SYMBOL_MAX: usize = 40;
/// A picture this size or larger on a side isn't a chart.
const MAX_SIDE: u32 = 10_000;

const BASE62: &[u8; 62] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/// A share's id: ten random letters and digits (about 59 bits), so a link
/// can't be guessed from another.
fn share_id() -> Result<String, CloudError> {
    let mut out = String::with_capacity(SHARE_ID_LEN);
    while out.len() < SHARE_ID_LEN {
        let mut random = [0u8; 16];
        getrandom::getrandom(&mut random).map_err(|_| CloudError::Invalid("random"))?;
        // 248 = 62 * 4: anything above it would favour the first letters.
        for b in random.into_iter().filter(|&b| b < 248) {
            if out.len() == SHARE_ID_LEN {
                break;
            }
            out.push(char::from(BASE62[usize::from(b % 62)]));
        }
    }
    Ok(out)
}

fn is_share_id(s: &str) -> bool {
    s.len() == SHARE_ID_LEN && s.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// A PNG's width and height, from its header; nothing if it isn't a PNG of
/// a sensible size.
fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || bytes.len() > MAX_IMAGE || !bytes.starts_with(&PNG_SIGNATURE) {
        return None;
    }
    if &bytes[12..16] != b"IHDR" {
        return None;
    }
    let side =
        |at: usize| u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
    let (w, h) = (side(16), side(20));
    ((1..MAX_SIDE).contains(&w) && (1..MAX_SIDE).contains(&h)).then_some((w, h))
}

/// What a share's page says about it, each label checked: the venue and
/// interval as the domain's own types, the market id as a chart window's
/// is, the symbol as plain letters, digits and a few marks.
fn share_data(
    get: impl Fn(&str) -> Option<String>,
    (width, height): (u32, u32),
) -> Result<Value, CloudError> {
    let venue: VenueId = get("x-pd-venue")
        .and_then(|v| serde_json::from_value(Value::String(v)).ok())
        .ok_or(CloudError::Invalid("venue"))?;
    let interval: CandleInterval = get("x-pd-interval")
        .and_then(|v| serde_json::from_value(Value::String(v)).ok())
        .ok_or(CloudError::Invalid("interval"))?;
    let market = get("x-pd-market")
        .filter(|m| crate::chart_window::market_ok(m))
        .ok_or(CloudError::Invalid("market"))?;
    let symbol = get("x-pd-symbol")
        .filter(|s| {
            !s.is_empty()
                && s.len() <= SYMBOL_MAX
                && s.chars().all(|c| {
                    c.is_ascii_alphanumeric()
                        || matches!(c, '-' | '/' | '_' | '.' | ':' | ' ' | '@')
                })
        })
        .ok_or(CloudError::Invalid("symbol"))?;
    Ok(serde_json::json!({
        "venue": venue,
        "interval": interval,
        "market": market,
        "symbol": symbol,
        "width": width,
        "height": height,
    }))
}

/// A share as the app lists it: its id, its link, its labels, when.
#[derive(Clone, Debug, Serialize)]
pub struct SharedChart {
    id: String,
    url: String,
    data: Value,
    #[serde(rename = "createdAt")]
    created_at: String,
}

#[derive(Deserialize)]
struct ShareRow {
    id: String,
    data: Value,
    created_at: String,
}

impl From<ShareRow> for SharedChart {
    fn from(row: ShareRow) -> Self {
        Self {
            url: format!("{SHARE_SITE}/x/{}", row.id),
            id: row.id,
            data: row.data,
            created_at: row.created_at,
        }
    }
}

/// Shares the PNG in the request body: the labels come in its headers
/// (`x-pd-venue`, `-market`, `-symbol`, `-interval`). The row goes first,
/// as the bucket takes an image only under a share of the uploader's own;
/// if the image fails, the row is taken back.
#[tauri::command]
pub async fn cloud_share_chart(
    state: State<'_, CloudState>,
    request: Request<'_>,
) -> Result<SharedChart, CloudError> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(CloudError::Invalid("image"));
    };
    let size = png_size(bytes).ok_or(CloudError::Invalid("image"))?;
    let headers = request.headers();
    let data = share_data(
        |name| {
            headers
                .get(name)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned)
        },
        size,
    )?;
    let id = share_id()?;
    let body = serde_json::json!({ "id": id, "data": data });
    let (status, answer) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, SHARES, access)?
                .header("Prefer", "return=representation")
                .json(&body))
        },
        64 * 1024,
    )
    .await?;
    if !(200..300).contains(&status) {
        return Err(rejected(status, &answer));
    }
    let row: ShareRow = serde_json::from_slice::<Vec<ShareRow>>(&answer)
        .ok()
        .and_then(|rows| rows.into_iter().next())
        .ok_or_else(|| CloudError::Rejected("the share wasn't stored".into()))?;

    let url = format!("/storage/v1/object/{SHARE_BUCKET}/{id}.png");
    let image = bytes.clone();
    let uploaded = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::POST, &url, access)?
                .header("Content-Type", "image/png")
                .header("cache-control", "max-age=31536000")
                .body(image.clone()))
        },
        64 * 1024,
    )
    .await;
    let failed = match uploaded {
        Ok((status, _)) if (200..300).contains(&status) => None,
        Ok((status, answer)) => Some(rejected(status, &answer)),
        Err(e) => Some(e),
    };
    if let Some(e) = failed {
        let _ = delete_share_row(&state, &id).await;
        return Err(e);
    }
    Ok(row.into())
}

/// The signed-in user's shares, newest first.
#[tauri::command]
pub async fn cloud_shares(state: State<'_, CloudState>) -> Result<Vec<SharedChart>, CloudError> {
    let params = [
        ("select", "id,data,created_at".to_owned()),
        ("order", "created_at.desc".to_owned()),
        ("limit", MAX_SHARES.to_string()),
    ];
    let (status, bytes) = send(
        &state,
        |access| {
            Ok(state
                .request(reqwest::Method::GET, SHARES, access)?
                .query(&params))
        },
        MAX_SHARES * 8 * 1024,
    )
    .await?;
    if status != 200 {
        return Err(rejected(status, &bytes));
    }
    let rows: Vec<ShareRow> = serde_json::from_slice(&bytes)
        .map_err(|_| CloudError::Rejected("the cloud's answer couldn't be read".into()))?;
    Ok(rows
        .into_iter()
        .filter(|r| is_share_id(&r.id))
        .map(SharedChart::from)
        .collect())
}

/// Takes a share down: its image (while the row still says whose it is),
/// then the row, so the link shows nothing.
#[tauri::command]
pub async fn cloud_delete_share(
    state: State<'_, CloudState>,
    id: String,
) -> Result<(), CloudError> {
    if !is_share_id(&id) {
        return Err(CloudError::Invalid("share"));
    }
    let url = format!("/storage/v1/object/{SHARE_BUCKET}/{id}.png");
    let (status, bytes) = send(
        &state,
        |access| state.request(reqwest::Method::DELETE, &url, access),
        64 * 1024,
    )
    .await?;
    // Already gone (an upload that never finished) is fine.
    if !(200..300).contains(&status) && status != 400 && status != 404 {
        return Err(rejected(status, &bytes));
    }
    delete_share_row(&state, &id).await
}

async fn delete_share_row(state: &CloudState, id: &str) -> Result<(), CloudError> {
    let filter = [("id", format!("eq.{id}"))];
    let (status, bytes) = send(
        state,
        |access| {
            Ok(state
                .request(reqwest::Method::DELETE, SHARES, access)?
                .query(&filter))
        },
        64 * 1024,
    )
    .await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(rejected(status, &bytes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_share_id_is_ten_letters_and_digits_and_each_is_new() {
        let a = share_id().unwrap();
        let b = share_id().unwrap();
        assert!(is_share_id(&a) && is_share_id(&b));
        assert_ne!(a, b);
        assert!(!is_share_id("short"));
        assert!(!is_share_id("abc/../xyz"));
        assert!(!is_share_id("abcdefghi_"));
    }

    #[test]
    fn reads_a_pngs_size_and_refuses_anything_else() {
        let mut png = PNG_SIGNATURE.to_vec();
        png.extend_from_slice(&[0, 0, 0, 13]);
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&1200u32.to_be_bytes());
        png.extend_from_slice(&700u32.to_be_bytes());
        png.extend_from_slice(&[8, 6, 0, 0, 0]);
        assert_eq!(png_size(&png), Some((1200, 700)));
        let mut jpeg = png.clone();
        jpeg[..3].copy_from_slice(&JPEG_SIGNATURE);
        assert_eq!(png_size(&jpeg), None);
        let mut huge = png.clone();
        huge[16..20].copy_from_slice(&20_000u32.to_be_bytes());
        assert_eq!(png_size(&huge), None);
        assert_eq!(png_size(&png[..20]), None);
    }

    #[test]
    fn a_shares_labels_are_checked() {
        let headers = |market: &str, symbol: &str, venue: &str, interval: &str| {
            let m = [
                ("x-pd-venue", venue.to_owned()),
                ("x-pd-interval", interval.to_owned()),
                ("x-pd-market", market.to_owned()),
                ("x-pd-symbol", symbol.to_owned()),
            ];
            move |name: &str| m.iter().find(|(k, _)| *k == name).map(|(_, v)| v.clone())
        };
        let ok = share_data(headers("BTCUSDT", "BTC-USDT", "bybit", "15m"), (1200, 700)).unwrap();
        assert_eq!(
            ok,
            serde_json::json!({
                "venue": "bybit", "interval": "15m", "market": "BTCUSDT",
                "symbol": "BTC-USDT", "width": 1200, "height": 700,
            })
        );
        assert!(share_data(headers("xyz:TSLA", "TSLA", "hyperliquid", "1d"), (1, 1)).is_ok());
        for (market, symbol, venue, interval) in [
            ("BTCUSDT", "BTC-USDT", "nasdaq", "15m"),
            ("BTCUSDT", "BTC-USDT", "bybit", "7m"),
            ("<script>", "BTC-USDT", "bybit", "15m"),
            ("BTCUSDT", "<b>BTC</b>", "bybit", "15m"),
            ("BTCUSDT", "", "bybit", "15m"),
        ] {
            assert!(
                share_data(headers(market, symbol, venue, interval), (1, 1)).is_err(),
                "{market} {symbol} {venue} {interval}"
            );
        }
    }

    #[test]
    fn checks_a_notification_before_it_goes() {
        let ok = NoteRecord {
            key: "1f0c3a4e-7b2d-4c1e-9a8f-0d2e6b5c4a31".into(),
            at: 1_762_400_000_000,
            note: serde_json::json!({ "type": "alert", "title": "BTC", "read": false }),
        };
        let row = note_row(&ok).unwrap();
        assert_eq!(row["note_key"], ok.key);
        assert!(row.get("user_id").is_none());
        let bad_key = NoteRecord {
            key: "Not A Key!".into(),
            ..ok.clone()
        };
        assert!(note_row(&bad_key).is_err());
        let bad_time = NoteRecord {
            at: 0,
            ..ok.clone()
        };
        assert!(note_row(&bad_time).is_err());
        let not_object = NoteRecord {
            note: serde_json::json!("text"),
            ..ok.clone()
        };
        assert!(note_row(&not_object).is_err());
        let huge = NoteRecord {
            note: serde_json::json!({ "body": "x".repeat(MAX_NOTE) }),
            ..ok
        };
        assert!(note_row(&huge).is_err());
    }

    #[test]
    fn checks_an_ai_chat_before_sending_it() {
        assert!(is_chat_key("mh2k9x-a1b2c3"));
        assert!(!is_chat_key(""));
        assert!(!is_chat_key("Upper"));
        assert!(!is_chat_key("a,b"));
        assert!(!is_chat_key("eq.x"));
        assert!(!is_chat_key(&"a".repeat(65)));
        let parts = |meta: Value, messages: Option<Value>, transcript: Option<Value>| AiChatParts {
            meta,
            messages,
            transcript,
        };
        // A rename: meta alone, so the rest stays as stored.
        let row = ai_chat_row("k1", &parts(serde_json::json!({"title": "t"}), None, None)).unwrap();
        assert_eq!(
            row,
            serde_json::json!({"chat_key": "k1", "meta": {"title": "t"}})
        );
        let row = ai_chat_row(
            "k1",
            &parts(
                serde_json::json!({}),
                Some(serde_json::json!([])),
                Some(Value::Null),
            ),
        )
        .unwrap();
        assert!(row.get("user_id").is_none());
        assert_eq!(row["transcript"], Value::Null);
        assert!(ai_chat_row("K!", &parts(serde_json::json!({}), None, None)).is_err());
        assert!(ai_chat_row("k", &parts(serde_json::json!([]), None, None)).is_err());
        assert!(ai_chat_row(
            "k",
            &parts(serde_json::json!({}), Some(serde_json::json!({})), None)
        )
        .is_err());
        let big = Value::String("x".repeat(MAX_AI_MESSAGES));
        assert!(ai_chat_row(
            "k",
            &parts(serde_json::json!({}), Some(Value::Array(vec![big])), None)
        )
        .is_err());
    }

    #[test]
    fn checks_a_backtest_run_before_it_goes() {
        let ok = BacktestRunRecord {
            ran_at: 1_762_400_000_000,
            version: 3,
            parts: serde_json::json!([{ "market": "BTC", "run": { "bars": [] } }]),
        };
        let row = backtest_run_row("s-mgx1-ab3cd", &ok).unwrap();
        assert_eq!(row["strategy_key"], "s-mgx1-ab3cd");
        assert_eq!(row["ran_at"], 1_762_400_000_000_i64);
        assert!(row.get("user_id").is_none());
        // The page's shape and the table's both read.
        for json in [
            r#"{"at":5,"version":1,"parts":[]}"#,
            r#"{"ran_at":5,"version":1,"parts":[]}"#,
        ] {
            let r: BacktestRunRecord = serde_json::from_str(json).unwrap();
            assert_eq!(r.ran_at, 5);
            assert_eq!(serde_json::to_value(&r).unwrap()["at"], 5);
        }
        assert!(backtest_run_row("S 1", &ok).is_err());
        assert!(backtest_run_row("", &ok).is_err());
        let not_a_list = BacktestRunRecord {
            parts: serde_json::json!({}),
            ..ok.clone()
        };
        assert!(backtest_run_row("s-1", &not_a_list).is_err());
        let no_time = BacktestRunRecord {
            ran_at: 0,
            ..ok.clone()
        };
        assert!(backtest_run_row("s-1", &no_time).is_err());
        let huge = BacktestRunRecord {
            parts: Value::Array(vec![Value::String("x".repeat(MAX_BACKTEST_RUN))]),
            ..ok
        };
        assert!(backtest_run_row("s-1", &huge).is_err());
    }

    const ID: &str = "3f2b8c1e-9a4d-4e2b-8f1a-2c3d4e5f6a7b";

    #[test]
    fn takes_only_an_https_project() {
        assert!(Config::checked("https://abc.supabase.co", "key").is_some());
        assert!(Config::checked("http://abc.supabase.co", "key").is_none());
        assert!(Config::checked("https://abc.supabase.co/path", "key").is_none());
        assert!(Config::checked("https://user@abc.supabase.co", "key").is_none());
        assert!(Config::checked("https://abc.supabase.co", "").is_none());
        assert!(Config::checked("https://abc.supabase.co", "a key").is_none());
    }

    #[test]
    fn checks_values_before_building_a_query() {
        let query = CloudQuery {
            account_key: Some("hyperliquid:0xabc".into()),
            from: Some("2026-10-26".into()),
            to: Some("2026-11-04".into()),
            ..Default::default()
        };
        let params = list_params(Collection::JournalDays, &query).unwrap();
        assert!(params.contains(&("account_key".into(), "eq.hyperliquid:0xabc".into())));
        assert!(params.contains(&("day".into(), "gte.2026-10-26".into())));

        let bad = |q: CloudQuery, c| list_params(c, &q).is_err();
        assert!(bad(
            CloudQuery {
                account_key: Some("a,b)".into()),
                ..Default::default()
            },
            Collection::Plans
        ));
        assert!(bad(
            CloudQuery {
                from: Some("2026-13-01".into()),
                ..Default::default()
            },
            Collection::JournalDays
        ));
        // Playbooks and ideas have no account or day.
        assert!(bad(
            CloudQuery {
                account_key: Some("bybit:1".into()),
                ..Default::default()
            },
            Collection::Ideas
        ));
        assert!(bad(
            CloudQuery {
                account_key: Some("bybit:1".into()),
                ..Default::default()
            },
            Collection::Notes
        ));
        assert!(bad(
            CloudQuery {
                account_key: Some("bybit:1".into()),
                ..Default::default()
            },
            Collection::Playbooks
        ));
        assert!(bad(
            CloudQuery {
                account_key: Some("bybit:1".into()),
                ..Default::default()
            },
            Collection::BacktestHistory
        ));
        assert!(bad(
            CloudQuery {
                trade_key: Some("x".into()),
                ..Default::default()
            },
            Collection::JournalDays
        ));
    }

    #[test]
    fn sends_only_the_tables_columns() {
        let record = CloudRecord {
            id: Some(ID.into()),
            account_key: Some("bybit:42".into()),
            day: Some("2026-11-04".into()),
            trade_key: Some("BTCUSDT:long:1:2".into()),
            playbook_id: None,
            data: serde_json::json!({ "lesson": "wait" }),
            updated_at: None,
        };
        let body = row(Collection::JournalDays, &record).unwrap();
        let keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["account_key", "data", "day"]);

        let body = row(Collection::TradeNotes, &record).unwrap();
        assert_eq!(body["playbook_id"], Value::Null);
        assert!(body.get("user_id").is_none());

        let body = row(Collection::Playbooks, &record).unwrap();
        let keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["data", "id"]);

        // An idea is an id and its data: no account, day or trade.
        let body = row(Collection::Ideas, &record).unwrap();
        let keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["data", "id"]);

        // So is a note.
        let body = row(Collection::Notes, &record).unwrap();
        let keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, ["data", "id"]);
    }

    #[test]
    fn refuses_records_that_dont_fit() {
        let base = CloudRecord {
            account_key: Some("bybit:42".into()),
            day: Some("2026-11-04".into()),
            data: serde_json::json!({}),
            ..Default::default()
        };
        assert!(
            row(Collection::Playbooks, &base).is_err(),
            "a playbook needs an id"
        );
        assert!(
            row(Collection::Ideas, &base).is_err(),
            "an idea needs an id"
        );
        assert!(row(Collection::Notes, &base).is_err(), "a note needs an id");
        let mut not_object = base.clone();
        not_object.data = serde_json::json!([1, 2]);
        assert!(row(Collection::JournalDays, &not_object).is_err());
        let mut huge = base.clone();
        huge.data = serde_json::json!({ "notes": "x".repeat(MAX_RECORD) });
        assert!(row(Collection::JournalDays, &huge).is_err());
        let mut bad_id = base;
        bad_id.id = Some("not-a-uuid".into());
        assert!(row(Collection::JournalDays, &bad_id).is_err());
    }

    #[test]
    fn reads_rows_with_snake_case_columns() {
        let rows = parse_rows(
            br#"[{"id":"3f2b8c1e-9a4d-4e2b-8f1a-2c3d4e5f6a7b","user_id":"u","account_key":"bybit:42",
                 "day":"2026-11-04","data":{"a":1},"updated_at":"2026-11-04T20:05:00Z"}]"#,
        )
        .unwrap();
        assert_eq!(rows[0].account_key.as_deref(), Some("bybit:42"));
        assert_eq!(rows[0].updated_at.as_deref(), Some("2026-11-04T20:05:00Z"));
        // And they go back to the page in camelCase.
        let json = serde_json::to_value(&rows[0]).unwrap();
        assert_eq!(json["accountKey"], "bybit:42");
    }

    #[test]
    fn attachments_are_images_under_the_owner() {
        let mut png = PNG_SIGNATURE.to_vec();
        png.extend([0; 32]);
        assert_eq!(image_kind(&png), Some(("image/png", "png")));
        assert_eq!(image_kind(b"<svg xmlns=...>  ....."), None);
        let stem = "0123456789abcdef0123456789abcdef";
        assert!(own_path(&format!("{ID}/{stem}.png"), ID));
        assert!(!own_path(&format!("{ID}/{stem}.png"), "other"));
        assert!(!own_path(&format!("{ID}/../x/{stem}.png"), ID));
        assert!(!own_path(&format!("{ID}/{stem}.svg"), ID));
    }

    #[test]
    fn checks_emails_and_days() {
        assert!(is_email("trader@example.com"));
        assert!(!is_email("trader"));
        assert!(!is_email("a b@example.com"));
        assert!(is_day("2026-02-28"));
        assert!(!is_day("2026-2-28"));
        assert!(!is_day("2026-00-10"));
    }

    #[test]
    fn errors_carry_no_token() {
        let e = rejected(400, br#"{"msg":"Token has expired or is invalid"}"#);
        assert_eq!(
            e,
            CloudError::Rejected("Token has expired or is invalid".into())
        );
        let e = rejected(500, b"<html>");
        assert_eq!(e, CloudError::Rejected("status 500".into()));
    }
}
