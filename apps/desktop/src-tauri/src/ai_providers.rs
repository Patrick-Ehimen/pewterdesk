//! The models behind PewterDesk AI, and how each one is asked: Anthropic's
//! Claude (Messages API), Google's Gemini (Interactions API), OpenAI's
//! ChatGPT models (Responses API), Mistral AI's and OpenRouter's free ones
//! (both Chat Completions). `ai_assistant` runs the analyst - its
//! tools, its chart marks, its chats; this module only turns one round of
//! it into each provider's request and reads the answer back.
//!
//! Security invariants - review any change here against
//! `.claude/commands/security-review.md`:
//! - Each provider is reached at one fixed address (`Provider::endpoint`),
//!   by the client in `AiState`, which follows no redirects. Nothing here
//!   takes a URL or host from the page.
//! - Each provider's key lives in the keychain under its own entry
//!   (`Provider::key_account`), is sent only to that provider's address, in
//!   the header that provider expects, and is never returned or logged.
//!   Errors are put into words here; a response body is never echoed whole.
//! - The model is one of a fixed list per provider (`Provider::models`).
//!   OpenRouter also sells paid models: only `:free` ones are listed, with no
//!   fallback models and no paid add-ons in the request, so it can't bill.
//! - A conversation is the provider's own transcript, appended to and handed
//!   back whole (every provider here checks its own reasoning signatures,
//!   so nothing in it is edited). A chat stays with the provider it began on.

use pewterdesk_core::VenueError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const CLAUDE_API: &str = "https://api.anthropic.com/v1/messages";
const CLAUDE_VERSION: &str = "2023-06-01";
/// Claude's refusal fallback, picked by Anthropic by the refusal's category.
const CLAUDE_FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const GEMINI_API: &str = "https://generativelanguage.googleapis.com/v1beta/interactions";
const OPENAI_API: &str = "https://api.openai.com/v1/responses";
const MISTRAL_API: &str = "https://api.mistral.ai/v1/chat/completions";
const OPENROUTER_API: &str = "https://openrouter.ai/api/v1/chat/completions";

const MAX_TOKENS: u32 = 16_000;
/// A per-minute rate limit is waited out, up to this long each time, this
/// many times a request. Gemini's free tier allows a few requests a minute,
/// and one question can take several; a daily quota asks for longer, and
/// fails as it is.
const MAX_RATE_WAIT: std::time::Duration = std::time::Duration::from_secs(65);
const RATE_RETRIES: u32 = 3;
/// Mistral's and OpenRouter's per-minute 429s say nothing of how long to
/// wait (no `Retry-After`): this long, `RATE_RETRIES` times.
const UNSAID_RATE_WAIT: std::time::Duration = std::time::Duration::from_secs(30);
/// Searches the provider's own web search may run in one answer.
const WEB_SEARCHES: u32 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Claude,
    Gemini,
    #[serde(rename = "openai")]
    OpenAi,
    Mistral,
    OpenRouter,
}

/// A model the trader can pick, as the page lists it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    provider: Provider,
    id: &'static str,
    label: &'static str,
    /// The provider's model when none is picked.
    default: bool,
    /// On the provider's free tier (Gemini's and OpenRouter's; the others have none).
    free: bool,
}

impl Provider {
    pub const ALL: [Provider; 5] = [
        Provider::Claude,
        Provider::Gemini,
        Provider::OpenAi,
        Provider::Mistral,
        Provider::OpenRouter,
    ];

    /// The keychain entry its key lives under.
    pub fn key_account(self) -> &'static str {
        match self {
            Provider::Claude => "anthropic:api",
            Provider::Gemini => "gemini:api",
            Provider::OpenAi => "openai:api",
            Provider::Mistral => "mistral:api",
            Provider::OpenRouter => "openrouter:api",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Provider::Claude => "Anthropic",
            Provider::Gemini => "Google",
            Provider::OpenAi => "OpenAI",
            Provider::Mistral => "Mistral AI",
            Provider::OpenRouter => "OpenRouter",
        }
    }

    fn endpoint(self) -> &'static str {
        match self {
            Provider::Claude => CLAUDE_API,
            Provider::Gemini => GEMINI_API,
            Provider::OpenAi => OPENAI_API,
            Provider::Mistral => MISTRAL_API,
            Provider::OpenRouter => OPENROUTER_API,
        }
    }

    /// The models it may be asked with, the default first.
    pub fn models(self) -> &'static [(&'static str, &'static str)] {
        match self {
            Provider::Claude => &[
                ("claude-opus-5-5", "Claude Opus 5.5"),
                ("claude-sonnet-5-5", "Claude Sonnet 5.5"),
            ],
            Provider::Gemini => &[
                ("gemini-3.8-flash", "Gemini 3.8 Flash"),
                ("gemini-helium", "Gemini Helium"),
                ("gemini-4-argon", "Gemini 4 Argon"),
                ("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite"),
            ],
            Provider::OpenAi => &[
                ("gpt-6-astra", "GPT-6 Astra"),
                ("gpt-6.1-sol", "GPT-6.1 Sol"),
                ("gpt-6-luna", "GPT-6 Luna"),
            ],
            Provider::Mistral => &[
                ("mistral-large-4", "Mistral Large 4"),
                ("ministral-14b-latest", "Ministral 14B"),
            ],
            // Free ones that take tools, from its public model list. Every
            // id must end in `:free`: without it the same model is billed.
            Provider::OpenRouter => &[
                ("z-ai/glm-5.3:free", "GLM 5.3"),
                ("prime-intellect/intellect-4:free", "INTELLECT-4"),
                ("google/gemma-4-31b-it:free", "Gemma 4 31B"),
            ],
        }
    }

    pub fn has_model(self, id: &str) -> bool {
        self.models().iter().any(|(m, _)| *m == id)
    }

    /// Whether `model` can be used on the provider's free tier: Gemini's,
    /// not for every model (Google's pricing page), and OpenRouter's `:free`
    /// models. Mistral's free plan no longer includes the API (its usage
    /// limits page, December 2026: a free key's calls fail with a 402).
    pub fn free_tier(self, model: &str) -> bool {
        match self {
            Provider::Gemini => matches!(
                model,
                "gemini-3.8-flash" | "gemini-helium" | "gemini-3.5-flash-lite"
            ),
            Provider::OpenRouter => model.ends_with(":free") && self.has_model(model),
            Provider::Claude | Provider::OpenAi | Provider::Mistral => false,
        }
    }

    /// Whether it has a web search of its own to declare. Mistral's is in
    /// its Agents API only, not Chat Completions; OpenRouter's is billed even
    /// with a free model.
    pub fn web_search(self) -> bool {
        !matches!(self, Provider::Mistral | Provider::OpenRouter)
    }

    /// Whether its requests should be kept small: Mistral counts tokens by
    /// the minute, and every round resends the conversation.
    pub fn lean(self) -> bool {
        self == Provider::Mistral
    }

    /// Whether a Mistral model takes `reasoning_effort`: Large 4 does,
    /// Ministral refuses it.
    fn mistral_reasons(model: &str) -> bool {
        model == "mistral-large-4"
    }

    /// Whether `key` looks like one of its keys: its own prefix where it has
    /// one, and only the characters keys use (Google's newer keys, "AQ.",
    /// have dots).
    pub fn key_ok(self, key: &str) -> bool {
        let dots = self == Provider::Gemini;
        let chars = key.len() <= 256
            && key.bytes().all(|b| {
                b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_') || (dots && b == b'.')
            });
        chars
            && match self {
                Provider::Claude => key.starts_with("sk-ant-"),
                Provider::OpenAi => {
                    key.starts_with("sk-")
                        && !key.starts_with("sk-ant-")
                        && !key.starts_with("sk-or-")
                }
                Provider::OpenRouter => key.starts_with("sk-or-") && key.len() >= 20,
                Provider::Gemini | Provider::Mistral => key.len() >= 20,
            }
    }
}

/// Every model the page can offer.
pub fn all_models() -> Vec<ModelInfo> {
    Provider::ALL
        .iter()
        .flat_map(|&provider| {
            provider
                .models()
                .iter()
                .enumerate()
                .map(move |(i, &(id, label))| ModelInfo {
                    provider,
                    id,
                    label,
                    default: i == 0,
                    free: provider.free_tier(id),
                })
        })
        .collect()
}

/// A tool the model asked for.
pub struct Call {
    pub id: String,
    pub name: String,
    pub input: Value,
}

/// How a round ended.
#[derive(Debug, PartialEq, Eq)]
pub enum RoundEnd {
    /// It asked for tools: run them and go round again.
    Tools,
    /// A long turn paused: go round again as it is.
    Pause,
    Done,
    /// The output limit.
    CutShort,
    /// The model declined.
    Refused,
}

/// One request and its answer: what it said, the tools it wants, and the
/// summary of its thinking where the provider gives one.
pub struct Round {
    pub text: String,
    pub calls: Vec<Call>,
    pub end: RoundEnd,
    /// Readable summaries of the model's reasoning this round (Claude's
    /// summarized thinking, Gemini's thought summaries, OpenAI's reasoning
    /// summaries, Mistral's thinking chunks, OpenRouter's reasoning): text, for the page to show.
    pub thoughts: Vec<String>,
}

/// The `text` of each `{type: "text", text}` (or `kind`) item in `items`.
fn item_texts(items: Option<&Value>, kind: &str) -> Vec<String> {
    items
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|i| i.get("type").and_then(Value::as_str) == Some(kind))
        .filter_map(|i| i.get("text").and_then(Value::as_str))
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
        .collect()
}

/// A tool's result, to hand back.
pub struct Outcome {
    pub id: String,
    pub name: String,
    pub text: String,
    pub error: bool,
}

/// Whether `transcript`'s entries are this provider's own kind.
pub fn transcript_ok(provider: Provider, transcript: &[Value]) -> bool {
    transcript.iter().all(|entry| match provider {
        Provider::Claude => {
            matches!(
                entry.get("role").and_then(Value::as_str),
                Some("user" | "assistant")
            ) && entry.get("content").is_some()
        }
        Provider::Gemini => entry.get("type").and_then(Value::as_str).is_some(),
        Provider::OpenAi => {
            entry.get("type").and_then(Value::as_str).is_some()
                || entry.get("role").and_then(Value::as_str).is_some()
        }
        // The system prompt goes with each request, never into the transcript.
        Provider::Mistral | Provider::OpenRouter => matches!(
            entry.get("role").and_then(Value::as_str),
            Some("user" | "assistant" | "tool")
        ),
    })
}

/// The trader's question, with the screen's context, as a turn.
pub fn user_turn(provider: Provider, context: &str, question: &str) -> Value {
    match provider {
        Provider::Claude => json!({
            "role": "user",
            "content": [{"type": "text", "text": context}, {"type": "text", "text": question}],
        }),
        Provider::Gemini => json!({
            "type": "user_input",
            "content": [{"type": "text", "text": context}, {"type": "text", "text": question}],
        }),
        Provider::OpenAi => json!({
            "role": "user",
            "content": [
                {"type": "input_text", "text": context},
                {"type": "input_text", "text": question},
            ],
        }),
        Provider::Mistral | Provider::OpenRouter => json!({
            "role": "user",
            "content": format!("{context}\n\n{question}"),
        }),
    }
}

/// The analyst's tools in each provider's form. `tools` is the neutral list:
/// `{name, description, input_schema}` each (every object closed, every
/// property required), and the provider's own web search with `web_search`
/// (Gemini's free tier has none: Google Search grounding is paid only).
///
/// Not in strict mode: a provider compiles strict schemas into one grammar,
/// and these tools together are past Claude's limit for it ("the compiled
/// grammar is too large"). Nothing relies on it - every tool's input is
/// checked in Rust (markets resolved, enums matched, numbers clamped, times
/// parsed), and what doesn't check out goes back to the model as an error.
pub fn tools_for(provider: Provider, tools: &[Value], web_search: bool) -> Value {
    let mut out: Vec<Value> = tools
        .iter()
        .map(|t| {
            let (name, description, schema) = (&t["name"], &t["description"], &t["input_schema"]);
            match provider {
                Provider::Claude => json!({
                    "name": name, "description": description, "input_schema": schema,
                }),
                Provider::Gemini => json!({
                    "type": "function", "name": name, "description": description, "parameters": schema,
                }),
                Provider::OpenAi => json!({
                    "type": "function", "name": name, "description": description,
                    "parameters": schema,
                }),
                Provider::Mistral | Provider::OpenRouter => json!({
                    "type": "function",
                    "function": {"name": name, "description": description, "parameters": schema},
                }),
            }
        })
        .collect();
    let search = match provider {
        Provider::Claude => Some(
            json!({"type": "web_search_20260209", "name": "web_search", "max_uses": WEB_SEARCHES}),
        ),
        Provider::Gemini => Some(json!({"type": "google_search", "search_types": ["web_search"]})),
        Provider::OpenAi => Some(json!({"type": "web_search"})),
        Provider::Mistral | Provider::OpenRouter => None,
    };
    if let Some(search) = search.filter(|_| web_search) {
        out.push(search);
    }
    Value::Array(out)
}

/// What went wrong asking a provider, for the page to put into words: an
/// invalid request whose detail is `ai:` and this as JSON (a provider isn't
/// a venue, so its refusals aren't a venue's rejection).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Failure {
    /// `key` (refused), `rate` (a per-minute limit), `quota` (a daily one),
    /// `billing` (the account has no credit, or its plan no API use),
    /// `unavailable`, `paidModel` (not on the free tier), `noKey`, `other`.
    kind: &'static str,
    provider: Provider,
    /// How long the provider asked to wait, where it said.
    wait_secs: Option<u64>,
    /// The provider's own words, bounded.
    detail: Option<String>,
}

/// An `ai:` failure, as `ai_ask` returns it.
pub fn failure(
    kind: &'static str,
    provider: Provider,
    wait: Option<std::time::Duration>,
    detail: Option<String>,
) -> VenueError {
    let failure = Failure {
        kind,
        provider,
        wait_secs: wait.map(|w| w.as_secs_f64().ceil() as u64),
        detail,
    };
    VenueError::InvalidRequest(format!(
        "ai:{}",
        serde_json::to_string(&failure).unwrap_or_default()
    ))
}

/// The provider's error, sorted for the page. Never the request.
fn api_error(
    provider: Provider,
    status: reqwest::StatusCode,
    body: &str,
    wait: Option<std::time::Duration>,
) -> VenueError {
    let message = serde_json::from_str::<Value>(body).ok().and_then(|v| {
        // Mistral puts it at the top level, the others under `error`.
        v.pointer("/error/message")
            .or_else(|| v.get("message"))
            .and_then(Value::as_str)
            .map(|m| {
                m.chars()
                    .filter(|c| !c.is_control())
                    .take(300)
                    .collect::<String>()
            })
    });
    let kind = match status.as_u16() {
        401 | 403 => "key",
        402 => "billing",
        429 => {
            // A day's allowance asks for longer than a minute's, or says so.
            let daily = message.as_deref().is_some_and(says_daily)
                || wait.is_some_and(|w| w > MAX_RATE_WAIT);
            if daily {
                "quota"
            } else {
                "rate"
            }
        }
        500..=599 => "unavailable",
        _ => "other",
    };
    let detail = message.or_else(|| (kind == "other").then(|| format!("HTTP {status}")));
    failure(kind, provider, wait, detail)
}

/// Whether a 429's words are of a day's allowance ("per day", or
/// OpenRouter's "free-models-per-day").
fn says_daily(message: &str) -> bool {
    let message = message.to_ascii_lowercase();
    message.contains("per day") || message.contains("per-day")
}

/// The status of an error OpenRouter sent inside a 200: a model that failed
/// after it began answers so, at the top level or on its choice.
fn error_within(body: &str) -> Option<reqwest::StatusCode> {
    let body = serde_json::from_str::<Value>(body).ok()?;
    let error = body
        .get("error")
        .or_else(|| body.pointer("/choices/0/error"))
        .filter(|e| !e.is_null())?;
    let code = error.get("code").and_then(Value::as_u64);
    Some(
        code.and_then(|c| u16::try_from(c).ok())
            .and_then(|c| reqwest::StatusCode::from_u16(c).ok())
            .filter(|s| s.is_client_error() || s.is_server_error())
            .unwrap_or(reqwest::StatusCode::BAD_GATEWAY),
    )
}

/// How long a 429 asks to wait: the `Retry-After` header, or Google's
/// `RetryInfo` (`"retryDelay": "40s"`), or "retry in 40s" in its message.
fn retry_delay(headers: &reqwest::header::HeaderMap, body: &str) -> Option<std::time::Duration> {
    let secs = |text: &str| {
        let number: String = text
            .trim()
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        number
            .parse::<f64>()
            .ok()
            .filter(|s| s.is_finite() && *s >= 0.0)
    };
    let from_header = headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(secs);
    let error = serde_json::from_str::<Value>(body).ok();
    let from_info = || {
        error
            .as_ref()?
            .pointer("/error/details")?
            .as_array()?
            .iter()
            .find_map(|d| d.get("retryDelay")?.as_str().and_then(secs))
    };
    let from_message = || {
        let message = error.as_ref()?.pointer("/error/message")?.as_str()?;
        let at = message.find("retry in ")? + "retry in ".len();
        secs(&message[at..])
    };
    let secs = from_header.or_else(from_info).or_else(from_message)?;
    Some(std::time::Duration::from_secs_f64(secs.min(3600.0)))
}

async fn post(
    http: &reqwest::Client,
    provider: Provider,
    key: &str,
    body: &Value,
) -> Result<Value, VenueError> {
    let mut retries = 0;
    loop {
        match post_once(http, provider, key, body).await {
            Err((_, Some(wait))) if retries < RATE_RETRIES => {
                retries += 1;
                tokio::time::sleep(wait + std::time::Duration::from_secs(1)).await;
            }
            done => return done.map_err(|(error, _)| error),
        }
    }
}

/// One attempt: the answer, or the error with how long a per-minute rate
/// limit asks to wait, when it's short enough to wait out.
async fn post_once(
    http: &reqwest::Client,
    provider: Provider,
    key: &str,
    body: &Value,
) -> Result<Value, (VenueError, Option<std::time::Duration>)> {
    let fail = |error: VenueError| (error, None);
    let request = http.post(provider.endpoint()).json(body);
    let request = match provider {
        Provider::Claude => request
            .header("x-api-key", key)
            .header("anthropic-version", CLAUDE_VERSION)
            .header("anthropic-beta", CLAUDE_FALLBACK_BETA),
        Provider::Gemini => request.header("x-goog-api-key", key),
        Provider::OpenAi | Provider::Mistral | Provider::OpenRouter => request.bearer_auth(key),
    };
    let response = request
        .send()
        .await
        .map_err(|e| fail(VenueError::Network(e.without_url().to_string())))?;
    let status = response.status();
    let headers = response.headers().clone();
    let text = response
        .text()
        .await
        .map_err(|e| fail(VenueError::Network(e.without_url().to_string())))?;
    let status = match provider {
        Provider::OpenRouter if status.is_success() => error_within(&text).unwrap_or(status),
        _ => status,
    };
    if !status.is_success() {
        let limited = status == reqwest::StatusCode::TOO_MANY_REQUESTS;
        if limited && provider == Provider::Mistral && no_allowance(&headers) {
            // A model the plan doesn't include: waiting won't help.
            return Err(fail(failure(
                "other",
                provider,
                None,
                Some(NO_ALLOWANCE.into()),
            )));
        }
        let wait = limited
            .then(|| {
                retry_delay(&headers, &text)
                    // A day's allowance isn't waited out.
                    .or(
                        (matches!(provider, Provider::Mistral | Provider::OpenRouter)
                            && !says_daily(&text))
                        .then_some(UNSAID_RATE_WAIT),
                    )
            })
            .flatten();
        let error = api_error(provider, status, &text, wait);
        return Err((error, wait.filter(|w| *w <= MAX_RATE_WAIT)));
    }
    serde_json::from_str(&text).map_err(|e| fail(VenueError::Network(e.to_string())))
}

const NO_ALLOWANCE: &str = "This model has no allowance on your Mistral plan.";

/// Whether Mistral's 429 says the model has a limit of nothing on this
/// plan: a per-minute limit of 0 (Medium and Small, on the free plan).
fn no_allowance(headers: &reqwest::header::HeaderMap) -> bool {
    [
        "x-ratelimit-limit-req-minute",
        "x-ratelimit-limit-tokens-minute",
    ]
    .iter()
    .any(|name| {
        headers
            .get(*name)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.trim() == "0")
    })
}

fn texts<'a>(blocks: impl Iterator<Item = &'a Value>, kind: &str) -> String {
    blocks
        .filter(|b| b.get("type").and_then(Value::as_str) == Some(kind))
        .filter_map(|b| b.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// A Gemini Interactions request. Every field is where the API's OpenAPI
/// spec puts it (`tool_choice` is in `generation_config`, not top level).
fn gemini_body(
    model: &str,
    system: &str,
    tools: &Value,
    messages: &[Value],
    effort: &str,
) -> Value {
    json!({
        "model": model,
        "input": messages,
        "system_instruction": system,
        "tools": tools,
        "generation_config": {
            "max_output_tokens": MAX_TOKENS,
            "thinking_level": effort,
            // Thought summaries, for the page to show while it works.
            "thinking_summaries": "auto",
            // Google Search with our functions: validated, not auto.
            "tool_choice": "validated",
        },
        "store": false,
    })
}

/// Who is asked, how, and with what: everything a round needs but the conversation.
pub struct Request<'a> {
    pub provider: Provider,
    pub key: &'a str,
    pub model: &'a str,
    pub system: &'a str,
    pub tools: &'a Value,
    /// Deep Think: harder reasoning, slower and dearer. A request setting,
    /// outside the conversation, so it can change from one question to the next.
    pub deep: bool,
}

/// Asks once, with the conversation so far, and appends the model's output
/// to `messages` as the provider gave it.
pub async fn round(
    http: &reqwest::Client,
    request: &Request<'_>,
    messages: &mut Vec<Value>,
) -> Result<Round, VenueError> {
    let Request {
        provider,
        key,
        model,
        system,
        tools,
        deep,
    } = *request;
    let effort = if deep { "high" } else { "medium" };
    match provider {
        Provider::Claude => {
            let body = json!({
                "model": model,
                "max_tokens": MAX_TOKENS,
                "fallbacks": "default",
                "system": system,
                "tools": tools,
                // Summarized: the reasoning as readable text, for the page
                // to show while it works (the default leaves it empty).
                "thinking": {"type": "adaptive", "display": "summarized"},
                "output_config": {"effort": effort},
                "cache_control": {"type": "ephemeral"},
                "messages": messages,
            });
            let response = post(http, provider, key, &body).await?;
            let stop = response
                .get("stop_reason")
                .and_then(Value::as_str)
                .unwrap_or("");
            if stop == "refusal" {
                return Ok(Round {
                    text: String::new(),
                    calls: Vec::new(),
                    end: RoundEnd::Refused,
                    thoughts: Vec::new(),
                });
            }
            let content = response
                .get("content")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let text = texts(content.iter(), "text");
            let thoughts = content
                .iter()
                .filter(|b| b.get("type").and_then(Value::as_str) == Some("thinking"))
                .filter_map(|b| b.get("thinking").and_then(Value::as_str))
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(str::to_owned)
                .collect();
            let calls = content
                .iter()
                .filter(|b| b.get("type").and_then(Value::as_str) == Some("tool_use"))
                .filter_map(|b| {
                    Some(Call {
                        id: b.get("id")?.as_str()?.to_owned(),
                        name: b.get("name")?.as_str()?.to_owned(),
                        input: b.get("input").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect::<Vec<_>>();
            let end = match stop {
                "tool_use" if !calls.is_empty() => RoundEnd::Tools,
                "pause_turn" => RoundEnd::Pause,
                "max_tokens" => RoundEnd::CutShort,
                _ => RoundEnd::Done,
            };
            if !content.is_empty() {
                messages.push(json!({"role": "assistant", "content": content}));
            }
            Ok(Round {
                text,
                calls,
                end,
                thoughts,
            })
        }
        Provider::Gemini => {
            let body = gemini_body(model, system, tools, messages, effort);
            let response = post(http, provider, key, &body).await?;
            let status = response.get("status").and_then(Value::as_str).unwrap_or("");
            if status == "failed" {
                return Err(VenueError::Rejected("Gemini couldn't answer that".into()));
            }
            let steps = response
                .get("steps")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let text = steps
                .iter()
                .filter(|s| s.get("type").and_then(Value::as_str) == Some("model_output"))
                .map(|s| {
                    texts(
                        s.get("content")
                            .and_then(Value::as_array)
                            .into_iter()
                            .flatten(),
                        "text",
                    )
                })
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
                .join("\n\n");
            let thoughts = steps
                .iter()
                .filter(|s| s.get("type").and_then(Value::as_str) == Some("thought"))
                .flat_map(|s| item_texts(s.get("summary"), "text"))
                .collect();
            let calls = steps
                .iter()
                .filter(|s| s.get("type").and_then(Value::as_str) == Some("function_call"))
                .filter_map(|s| {
                    Some(Call {
                        id: s.get("id")?.as_str()?.to_owned(),
                        name: s.get("name")?.as_str()?.to_owned(),
                        input: s.get("arguments").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect::<Vec<_>>();
            let end = if !calls.is_empty() {
                RoundEnd::Tools
            } else if status == "incomplete" || status == "budget_exceeded" {
                RoundEnd::CutShort
            } else if steps.is_empty() {
                RoundEnd::Refused
            } else {
                RoundEnd::Done
            };
            messages.extend(steps);
            Ok(Round {
                text,
                calls,
                end,
                thoughts,
            })
        }
        Provider::OpenAi => {
            let body = json!({
                "model": model,
                "instructions": system,
                "input": messages,
                "tools": tools,
                // Reasoning summaries, for the page to show while it works.
                "reasoning": {"effort": effort, "summary": "auto"},
                "max_output_tokens": MAX_TOKENS,
                "store": false,
            });
            let response = post(http, provider, key, &body).await?;
            let output = response
                .get("output")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let refused = output.iter().any(|item| {
                item.get("content")
                    .and_then(Value::as_array)
                    .is_some_and(|c| {
                        c.iter()
                            .any(|b| b.get("type").and_then(Value::as_str) == Some("refusal"))
                    })
            });
            if refused {
                return Ok(Round {
                    text: String::new(),
                    calls: Vec::new(),
                    end: RoundEnd::Refused,
                    thoughts: Vec::new(),
                });
            }
            let thoughts = output
                .iter()
                .filter(|i| i.get("type").and_then(Value::as_str) == Some("reasoning"))
                .flat_map(|i| item_texts(i.get("summary"), "summary_text"))
                .collect();
            let text = output
                .iter()
                .filter(|i| i.get("type").and_then(Value::as_str) == Some("message"))
                .map(|i| {
                    texts(
                        i.get("content")
                            .and_then(Value::as_array)
                            .into_iter()
                            .flatten(),
                        "output_text",
                    )
                })
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
                .join("\n\n");
            let calls = output
                .iter()
                .filter(|i| i.get("type").and_then(Value::as_str) == Some("function_call"))
                .filter_map(|i| {
                    // Arguments arrive as a JSON string.
                    let input =
                        serde_json::from_str(i.get("arguments")?.as_str()?).unwrap_or(Value::Null);
                    Some(Call {
                        id: i.get("call_id")?.as_str()?.to_owned(),
                        name: i.get("name")?.as_str()?.to_owned(),
                        input,
                    })
                })
                .collect::<Vec<_>>();
            let status = response.get("status").and_then(Value::as_str).unwrap_or("");
            let end = if !calls.is_empty() {
                RoundEnd::Tools
            } else if status == "incomplete" {
                RoundEnd::CutShort
            } else {
                RoundEnd::Done
            };
            messages.extend(output);
            Ok(Round {
                text,
                calls,
                end,
                thoughts,
            })
        }
        Provider::Mistral => {
            let body = mistral_body(model, system, tools, messages, deep);
            let response = post(http, provider, key, &body).await?;
            chat_round(provider, &response, messages)
        }
        Provider::OpenRouter => {
            let body = openrouter_body(model, system, tools, messages, deep);
            let response = post(http, provider, key, &body).await?;
            chat_round(provider, &response, messages)
        }
    }
}

/// A Mistral Chat Completions request: the system prompt first, then the
/// conversation as it is.
fn mistral_body(model: &str, system: &str, tools: &Value, messages: &[Value], deep: bool) -> Value {
    let mut all = Vec::with_capacity(messages.len() + 1);
    all.push(json!({"role": "system", "content": system}));
    all.extend(messages.iter().cloned());
    let mut body = json!({
        "model": model,
        "messages": all,
        "tools": tools,
        "max_tokens": MAX_TOKENS,
    });
    if Provider::mistral_reasons(model) {
        body["reasoning_effort"] = json!(if deep { "high" } else { "medium" });
    }
    body
}

/// An OpenRouter Chat Completions request: one model, no fallbacks, no
/// plugins - nothing that could be billed.
fn openrouter_body(
    model: &str,
    system: &str,
    tools: &Value,
    messages: &[Value],
    deep: bool,
) -> Value {
    let mut all = Vec::with_capacity(messages.len() + 1);
    all.push(json!({"role": "system", "content": system}));
    all.extend(messages.iter().cloned());
    // Gemma's reasoning is a switch; the others always reason, at "low",
    // "high" or "max".
    let reasoning = if model.starts_with("google/gemma") {
        json!({"enabled": deep})
    } else {
        json!({"effort": if deep { "high" } else { "low" }})
    };
    json!({
        "model": model,
        "messages": all,
        "tools": tools,
        "max_tokens": MAX_TOKENS,
        "reasoning": reasoning,
    })
}

/// Reads a Chat Completions answer (Mistral's, OpenRouter's) and appends its
/// message. The message goes back as it was given (Mistral's thinking chunks
/// and OpenRouter's `reasoning_details` included, which they take back), but
/// for a null `tool_calls`, left out.
fn chat_round(
    provider: Provider,
    response: &Value,
    messages: &mut Vec<Value>,
) -> Result<Round, VenueError> {
    let name = provider.name();
    let choice = response
        .pointer("/choices/0")
        .ok_or_else(|| VenueError::Network(format!("{name} sent no answer")))?;
    let finish = choice
        .get("finish_reason")
        .and_then(Value::as_str)
        .unwrap_or("");
    if finish == "error" {
        return Err(VenueError::Rejected(format!("{name} couldn't answer that")));
    }
    let mut message = choice.get("message").cloned().unwrap_or(Value::Null);
    let text = match message.get("content") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(chunks)) => texts(chunks.iter(), "text"),
        _ => String::new(),
    };
    let mut thoughts: Vec<String> = message
        .get("content")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|c| c.get("type").and_then(Value::as_str) == Some("thinking"))
        .flat_map(|c| item_texts(c.get("thinking"), "text"))
        .collect();
    // OpenRouter's, as one string beside the content.
    if let Some(reasoning) = message.get("reasoning").and_then(Value::as_str) {
        let reasoning = reasoning.trim();
        if !reasoning.is_empty() {
            thoughts.push(reasoning.to_owned());
        }
    }
    let calls = message
        .get("tool_calls")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|c| {
            let function = c.get("function")?;
            // Arguments arrive as a JSON string (an object, sometimes).
            let input = match function.get("arguments")? {
                Value::String(s) => serde_json::from_str(s).unwrap_or(Value::Null),
                other => other.clone(),
            };
            Some(Call {
                id: c.get("id")?.as_str()?.to_owned(),
                name: function.get("name")?.as_str()?.to_owned(),
                input,
            })
        })
        .collect::<Vec<_>>();
    let end = if !calls.is_empty() {
        RoundEnd::Tools
    } else if matches!(finish, "length" | "model_length") {
        RoundEnd::CutShort
    } else {
        RoundEnd::Done
    };
    if let Some(fields) = message.as_object_mut() {
        if fields.get("tool_calls").is_some_and(Value::is_null) {
            fields.remove("tool_calls");
        }
        if fields.get("role").and_then(Value::as_str) == Some("assistant") {
            messages.push(message);
        }
    }
    Ok(Round {
        text,
        calls,
        end,
        thoughts,
    })
}

/// A round's tool results, as the entries to append.
pub fn results(provider: Provider, outcomes: Vec<Outcome>) -> Vec<Value> {
    match provider {
        // Every result of the round in one message.
        Provider::Claude => vec![json!({
            "role": "user",
            "content": outcomes.into_iter().map(|o| json!({
                "type": "tool_result", "tool_use_id": o.id, "content": o.text, "is_error": o.error,
            })).collect::<Vec<_>>(),
        })],
        Provider::Gemini => outcomes
            .into_iter()
            .map(|o| {
                json!({
                    "type": "function_result", "call_id": o.id, "name": o.name,
                    "result": [{"type": "text", "text": o.text}], "is_error": o.error,
                })
            })
            .collect(),
        Provider::OpenAi => outcomes
            .into_iter()
            .map(|o| {
                json!({
                    "type": "function_call_output", "call_id": o.id,
                    "output": if o.error { format!("error: {}", o.text) } else { o.text },
                })
            })
            .collect(),
        Provider::Mistral | Provider::OpenRouter => outcomes
            .into_iter()
            .map(|o| {
                json!({
                    "role": "tool", "tool_call_id": o.id, "name": o.name,
                    "content": if o.error { format!("error: {}", o.text) } else { o.text },
                })
            })
            .collect(),
    }
}

/// An answer cut short after its tool results ends on them; Claude, Mistral
/// and OpenRouter need a turn of the model's after them before the next question.
pub fn close_turn(provider: Provider, messages: &mut Vec<Value>, asked_at: usize) {
    let results_role = match provider {
        Provider::Claude => "user",
        Provider::Mistral | Provider::OpenRouter => "tool",
        Provider::Gemini | Provider::OpenAi => return,
    };
    if messages.len() <= asked_at + 1 {
        return;
    }
    if messages
        .last()
        .and_then(|m| m.get("role"))
        .and_then(Value::as_str)
        == Some(results_role)
    {
        messages.push(json!({
            "role": "assistant",
            "content": [{"type": "text", "text": "(stopped here)"}],
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool() -> Value {
        json!({
            "name": "get_candles",
            "description": "Candles.",
            "input_schema": {"type": "object", "properties": {"market": {"type": "string"}}, "required": ["market"], "additionalProperties": false},
        })
    }

    #[test]
    fn writes_the_tools_in_each_providers_form() {
        let claude = tools_for(Provider::Claude, &[tool()], true);
        assert_eq!(claude[0]["input_schema"]["required"], json!(["market"]));
        // Not strict: the tools together are too large a grammar for it.
        assert!(claude[0].get("strict").is_none());
        assert_eq!(claude[1]["type"], json!("web_search_20260209"));

        let gemini = tools_for(Provider::Gemini, &[tool()], true);
        assert_eq!(gemini[0]["type"], json!("function"));
        assert_eq!(
            gemini[0]["parameters"]["properties"]["market"]["type"],
            json!("string")
        );
        assert_eq!(
            gemini[1],
            json!({"type": "google_search", "search_types": ["web_search"]})
        );

        let openai = tools_for(Provider::OpenAi, &[tool()], true);
        assert!(openai[0].get("strict").is_none());
        assert_eq!(
            openai[0]["parameters"]["additionalProperties"],
            json!(false)
        );
        assert_eq!(openai[1], json!({"type": "web_search"}));
    }

    #[test]
    fn reads_how_long_a_rate_limit_asks_to_wait() {
        use reqwest::header::{HeaderMap, HeaderValue, RETRY_AFTER};
        use std::time::Duration;
        let none = HeaderMap::new();
        // Gemini's free tier, as it answered.
        let gemini = r#"{"error":{"code":429,"message":"Rate limit exceeded for model gemini-3.8-flash (limit: 5 requests per minute on Free Tier). Please retry in 40s or upgrade your tier.","status":"RESOURCE_EXHAUSTED"}}"#;
        assert_eq!(retry_delay(&none, gemini), Some(Duration::from_secs(40)));
        let info = r#"{"error":{"message":"quota","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"12.5s"}]}}"#;
        assert_eq!(
            retry_delay(&none, info),
            Some(Duration::from_secs_f64(12.5))
        );
        let mut headers = HeaderMap::new();
        headers.insert(RETRY_AFTER, HeaderValue::from_static("7"));
        assert_eq!(retry_delay(&headers, "{}"), Some(Duration::from_secs(7)));
        assert_eq!(
            retry_delay(&none, r#"{"error":{"message":"daily quota"}}"#),
            None
        );
        assert_eq!(retry_delay(&none, "not json"), None);
    }

    #[test]
    fn leaves_web_search_out_when_asked() {
        // Gemini's free tier: Google Search grounding is paid only.
        let gemini = tools_for(Provider::Gemini, &[tool()], false);
        assert_eq!(gemini.as_array().map(Vec::len), Some(1));
        assert_eq!(gemini[0]["name"], json!("get_candles"));
    }

    #[test]
    fn knows_which_models_are_on_the_free_tier() {
        assert!(Provider::Gemini.free_tier("gemini-3.8-flash"));
        assert!(Provider::Gemini.free_tier("gemini-helium"));
        assert!(Provider::Gemini.free_tier("gemini-3.5-flash-lite"));
        assert!(!Provider::Gemini.free_tier("gemini-4-argon"));
        assert!(!Provider::Claude.free_tier("claude-sonnet-5-5"));
        assert!(!Provider::OpenAi.free_tier("gpt-6-luna"));
        // Every free model is one the page can pick.
        for (id, _) in Provider::Gemini.models() {
            if Provider::Gemini.free_tier(id) {
                assert!(Provider::Gemini.has_model(id));
            }
        }
    }

    #[test]
    fn asks_gemini_only_with_fields_its_spec_has() {
        // From the Interactions API's OpenAPI spec (ModelInteraction, GenerationConfig).
        const TOP: [&str; 17] = [
            "model",
            "input",
            "system_instruction",
            "tools",
            "generation_config",
            "store",
            "stream",
            "background",
            "previous_interaction_id",
            "response_format",
            "response_mime_type",
            "response_modalities",
            "safety_settings",
            "service_tier",
            "webhook_config",
            "labels",
            "environment",
        ];
        const GENERATION: [&str; 9] = [
            "max_output_tokens",
            "seed",
            "stop_sequences",
            "thinking_level",
            "thinking_summaries",
            "tool_choice",
            "speech_config",
            "temperature",
            "top_p",
        ];
        let body = gemini_body("gemini-3.8-flash", "sys", &json!([]), &[], "high");
        assert_eq!(body["generation_config"]["thinking_level"], json!("high"));
        for key in body.as_object().unwrap().keys() {
            assert!(TOP.contains(&key.as_str()), "{key} isn't a request field");
        }
        for key in body["generation_config"].as_object().unwrap().keys() {
            assert!(
                GENERATION.contains(&key.as_str()),
                "{key} isn't a generation_config field"
            );
        }
        assert_eq!(body["generation_config"]["tool_choice"], json!("validated"));
        assert_eq!(
            body["generation_config"]["thinking_summaries"],
            json!("auto")
        );
        assert_eq!(body["store"], json!(false));
    }

    #[test]
    fn sorts_what_a_provider_refused_without_calling_it_a_venue() {
        use std::time::Duration;
        let failure_of = |err: VenueError| match err {
            VenueError::InvalidRequest(detail) => {
                serde_json::from_str::<Value>(detail.strip_prefix("ai:").unwrap()).unwrap()
            }
            other => panic!("not an invalid request: {other:?}"),
        };
        let err = api_error(
            Provider::Gemini,
            reqwest::StatusCode::BAD_REQUEST,
            r#"{"error":{"message":"Unknown parameter 'x'."}}"#,
            None,
        );
        assert_eq!(
            failure_of(err),
            json!({"kind": "other", "provider": "gemini", "waitSecs": null, "detail": "Unknown parameter 'x'."})
        );
        let err = api_error(
            Provider::OpenAi,
            reqwest::StatusCode::UNAUTHORIZED,
            "",
            None,
        );
        assert_eq!(failure_of(err)["kind"], json!("key"));
        let minute = r#"{"error":{"message":"Rate limit exceeded (limit: 5 requests per minute on Free Tier). Please retry in 40s."}}"#;
        let err = api_error(
            Provider::Gemini,
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            minute,
            Some(Duration::from_secs_f64(39.2)),
        );
        let rate = failure_of(err);
        assert_eq!(rate["kind"], json!("rate"));
        assert_eq!(rate["waitSecs"], json!(40));
        let day =
            r#"{"error":{"message":"Quota exceeded (limit: 20 requests per day on Free Tier)."}}"#;
        let err = api_error(
            Provider::Gemini,
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            day,
            None,
        );
        assert_eq!(failure_of(err)["kind"], json!("quota"));
        let err = api_error(
            Provider::Gemini,
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            "{}",
            Some(Duration::from_secs(3 * 3600)),
        );
        assert_eq!(failure_of(err)["kind"], json!("quota"));
        let err = api_error(Provider::Claude, reqwest::StatusCode::BAD_GATEWAY, "", None);
        assert_eq!(
            failure_of(err),
            json!({"kind": "unavailable", "provider": "claude", "waitSecs": null, "detail": null})
        );
    }

    #[test]
    fn hands_results_back_in_each_providers_form() {
        let outcome = || {
            vec![Outcome {
                id: "c1".into(),
                name: "get_candles".into(),
                text: "no".into(),
                error: true,
            }]
        };
        let claude = results(Provider::Claude, outcome());
        assert_eq!(claude.len(), 1);
        assert_eq!(claude[0]["content"][0]["tool_use_id"], json!("c1"));
        let gemini = results(Provider::Gemini, outcome());
        assert_eq!(gemini[0]["type"], json!("function_result"));
        assert_eq!(gemini[0]["call_id"], json!("c1"));
        let openai = results(Provider::OpenAi, outcome());
        assert_eq!(openai[0]["type"], json!("function_call_output"));
        assert_eq!(openai[0]["output"], json!("error: no"));
    }

    #[test]
    fn checks_keys_by_provider() {
        assert!(Provider::Claude.key_ok("sk-ant-api03-abc_DEF"));
        assert!(!Provider::Claude.key_ok("sk-proj-abc"));
        assert!(Provider::OpenAi.key_ok("sk-proj-abc_DEF-123"));
        assert!(!Provider::OpenAi.key_ok("sk-ant-api03-abc"));
        assert!(Provider::Gemini.key_ok("AIzaSyA1234567890abcdefghijklmnopqrs"));
        // Google's newer format, with dots (a made-up key of that shape).
        assert!(Provider::Gemini.key_ok("AQ.Ab8Xx0ExampleKeyOnly-not_real.Zz9"));
        assert!(!Provider::OpenAi.key_ok("sk-proj.abc"));
        assert!(!Provider::Gemini.key_ok("short"));
        assert!(!Provider::Gemini.key_ok("AIzaSyA1234567890abc def ghijklmnop"));
    }

    #[test]
    fn knows_each_providers_transcript() {
        let claude = [json!({"role": "user", "content": "hi"})];
        let gemini = [
            json!({"type": "user_input", "content": []}),
            json!({"type": "thought", "signature": "x"}),
        ];
        let openai = [
            json!({"role": "user", "content": []}),
            json!({"type": "reasoning", "encrypted_content": "x"}),
        ];
        assert!(transcript_ok(Provider::Claude, &claude));
        assert!(!transcript_ok(Provider::Claude, &gemini));
        assert!(transcript_ok(Provider::Gemini, &gemini));
        assert!(!transcript_ok(Provider::Gemini, &claude));
        assert!(transcript_ok(Provider::OpenAi, &openai));
    }

    #[test]
    fn lists_models_with_one_default_each() {
        let models = all_models();
        for provider in Provider::ALL {
            let mine: Vec<_> = models.iter().filter(|m| m.provider == provider).collect();
            assert_eq!(mine.iter().filter(|m| m.default).count(), 1);
            assert!(mine.iter().all(|m| provider.has_model(m.id)));
        }
        assert!(!Provider::Gemini.has_model("gpt-6-astra"));
    }

    #[test]
    fn asks_mistral_in_chat_completions_form() {
        let tools = tools_for(Provider::Mistral, &[tool()], true);
        // No web search to declare: Mistral's is in its Agents API only.
        assert_eq!(tools.as_array().map(Vec::len), Some(1));
        assert_eq!(tools[0]["type"], json!("function"));
        assert_eq!(tools[0]["function"]["name"], json!("get_candles"));
        assert_eq!(
            tools[0]["function"]["parameters"]["required"],
            json!(["market"])
        );

        let turn = user_turn(Provider::Mistral, "<context/>", "btc?");
        assert_eq!(
            turn,
            json!({"role": "user", "content": "<context/>\n\nbtc?"})
        );
        let body = mistral_body(
            "mistral-large-4",
            "sys",
            &tools,
            std::slice::from_ref(&turn),
            true,
        );
        assert_eq!(
            body["messages"][0],
            json!({"role": "system", "content": "sys"})
        );
        assert_eq!(body["messages"][1], turn);
        assert_eq!(body["reasoning_effort"], json!("high"));
        let body = mistral_body("mistral-large-4", "sys", &tools, &[], false);
        assert_eq!(body["reasoning_effort"], json!("medium"));
        // Ministral refuses reasoning_effort.
        let body = mistral_body("ministral-14b-latest", "sys", &tools, &[], true);
        assert!(body.get("reasoning_effort").is_none());
    }

    #[test]
    fn reads_mistrals_answers() {
        // As Mistral Large 4 answered: a tool call after its thinking.
        let call = json!({"choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
            "role": "assistant",
            "tool_calls": [{"id": "IukOwmy8V", "type": "function", "index": 0,
                "function": {"name": "get_price", "arguments": "{\"market\": \"BTC\"}"}}],
            "content": [{"type": "thinking", "thinking": [{"type": "text", "text": "use get_price"}], "closed": true}],
        }}]});
        let mut messages = vec![json!({"role": "user", "content": "q"})];
        let round = chat_round(Provider::Mistral, &call, &mut messages).unwrap();
        assert_eq!(round.end, RoundEnd::Tools);
        assert_eq!(round.text, "");
        assert_eq!(round.calls[0].id, "IukOwmy8V");
        assert_eq!(round.calls[0].name, "get_price");
        assert_eq!(round.calls[0].input, json!({"market": "BTC"}));
        assert_eq!(round.thoughts, vec!["use get_price".to_owned()]);
        // Kept as given, thinking and all: Mistral takes it back.
        assert_eq!(messages[1], call["choices"][0]["message"]);

        let answer = json!({"choices": [{"finish_reason": "stop", "message": {
            "role": "assistant", "tool_calls": null,
            "content": [
                {"type": "thinking", "thinking": [{"type": "text", "text": "hm"}], "closed": true},
                {"type": "text", "text": "BTC is 64,210."},
            ],
        }}]});
        let round = chat_round(Provider::Mistral, &answer, &mut messages).unwrap();
        assert_eq!(round.end, RoundEnd::Done);
        assert_eq!(round.text, "BTC is 64,210.");
        assert!(messages[2].get("tool_calls").is_none());

        let short = json!({"choices": [{"finish_reason": "length", "message": {"role": "assistant", "content": "cut"}}]});
        let round = chat_round(Provider::Mistral, &short, &mut messages).unwrap();
        assert_eq!(
            (round.end, round.text.as_str()),
            (RoundEnd::CutShort, "cut")
        );
        assert!(chat_round(Provider::Mistral, &json!({}), &mut messages).is_err());
        assert!(transcript_ok(Provider::Mistral, &messages));
    }

    #[test]
    fn hands_mistral_its_results_and_closes_its_turns() {
        let results = results(
            Provider::Mistral,
            vec![Outcome {
                id: "c1".into(),
                name: "get_candles".into(),
                text: "no".into(),
                error: true,
            }],
        );
        assert_eq!(
            results[0],
            json!({"role": "tool", "tool_call_id": "c1", "name": "get_candles", "content": "error: no"})
        );
        // Cut short on its tool results, it needs a turn of its own before the next question.
        let mut messages = vec![json!({"role": "user", "content": "q"}), results[0].clone()];
        close_turn(Provider::Mistral, &mut messages, 0);
        assert_eq!(messages.len(), 3);
        assert_eq!(messages[2]["role"], json!("assistant"));
        assert!(transcript_ok(Provider::Mistral, &messages));
        assert!(!transcript_ok(
            Provider::Mistral,
            &[json!({"role": "system", "content": "x"})]
        ));
        assert!(!transcript_ok(
            Provider::Mistral,
            &[json!({"type": "user_input"})]
        ));
    }

    #[test]
    fn sorts_mistrals_refusals() {
        use reqwest::header::{HeaderMap, HeaderValue};
        let failure_of = |err: VenueError| match err {
            VenueError::InvalidRequest(detail) => {
                serde_json::from_str::<Value>(detail.strip_prefix("ai:").unwrap()).unwrap()
            }
            other => panic!("not an invalid request: {other:?}"),
        };
        // Mistral's words are at the top level.
        let body = r#"{"object":"error","message":"Rate limit exceeded","type":"rate_limited","code":"1300"}"#;
        let err = api_error(
            Provider::Mistral,
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            body,
            Some(UNSAID_RATE_WAIT),
        );
        let rate = failure_of(err);
        assert_eq!(rate["kind"], json!("rate"));
        assert_eq!(rate["detail"], json!("Rate limit exceeded"));
        // A model the plan has nothing of: its limits are 0.
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-ratelimit-limit-req-minute",
            HeaderValue::from_static("0"),
        );
        assert!(no_allowance(&headers));
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-ratelimit-limit-req-minute",
            HeaderValue::from_static("50"),
        );
        headers.insert(
            "x-ratelimit-limit-tokens-minute",
            HeaderValue::from_static("20000"),
        );
        assert!(!no_allowance(&headers));
    }

    #[test]
    fn knows_mistrals_plan_and_keys() {
        // Its free plan has no API use any more.
        assert!(!Provider::Mistral.free_tier("mistral-large-4"));
        let err = api_error(
            Provider::Mistral,
            reqwest::StatusCode::PAYMENT_REQUIRED,
            r#"{"message":"no API usage on this plan","code":"2314"}"#,
            None,
        );
        assert!(format!("{err:?}").contains("billing"));
        assert!(!Provider::Mistral.web_search());
        assert!(Provider::Mistral.lean());
        assert!(!Provider::Claude.lean());
        // A made-up key of the new shape, and the older bare one.
        assert!(Provider::Mistral.key_ok("mstrl_Example0nlyKey_not-real0000000000"));
        // (Built at run time: a key-shaped literal trips secret scanning.)
        assert!(Provider::Mistral.key_ok(&"AbCdEfGh".repeat(4)));
        assert!(!Provider::Mistral.key_ok("mstrl_short"));
        assert!(!Provider::Mistral.key_ok("mstrl_Example0nly Key_not-real0000000"));
    }

    #[test]
    fn closes_only_claudes_cut_short_turns() {
        let mut claude = vec![
            json!({"role": "user", "content": "q"}),
            json!({"role": "user", "content": []}),
        ];
        close_turn(Provider::Claude, &mut claude, 0);
        assert_eq!(claude.len(), 3);
        let mut gemini = vec![
            json!({"type": "user_input"}),
            json!({"type": "function_result"}),
        ];
        close_turn(Provider::Gemini, &mut gemini, 0);
        assert_eq!(gemini.len(), 2);
    }

    #[test]
    fn asks_openrouter_only_for_what_is_free() {
        for (id, _) in Provider::OpenRouter.models() {
            assert!(id.ends_with(":free"), "{id} would be billed");
            assert!(Provider::OpenRouter.free_tier(id));
            let body = openrouter_body(id, "sys", &json!([]), &[], false);
            let keys: Vec<_> = body.as_object().unwrap().keys().cloned().collect();
            // No `models` (fallbacks) and no `plugins` (paid add-ons).
            for key in &keys {
                assert!(
                    ["model", "messages", "tools", "max_tokens", "reasoning"]
                        .contains(&key.as_str()),
                    "{key}"
                );
            }
        }
        assert!(!Provider::OpenRouter.has_model("z-ai/glm-5.3"));
        assert!(!Provider::OpenRouter.free_tier("other/model:free"));
        assert!(!Provider::OpenRouter.web_search());
        let glm = openrouter_body("z-ai/glm-5.3:free", "s", &json!([]), &[], true);
        assert_eq!(glm["reasoning"], json!({"effort": "high"}));
        let gemma = openrouter_body("google/gemma-4-31b-it:free", "s", &json!([]), &[], false);
        assert_eq!(gemma["reasoning"], json!({"enabled": false}));
        // Its keys go to it alone.
        let key = format!("sk-or-v1-{}", "0a".repeat(32));
        assert!(Provider::OpenRouter.key_ok(&key));
        assert!(!Provider::OpenAi.key_ok(&key));
        assert!(!Provider::OpenRouter.key_ok("sk-proj-abc_DEF-1234567890"));
    }

    #[test]
    fn reads_openrouters_answers_and_errors() {
        let call = json!({"choices": [{"finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": null, "reasoning": " look first ",
            "reasoning_details": [{"type": "reasoning.text", "text": "look first"}],
            "tool_calls": [{"id": "c1", "type": "function",
                "function": {"name": "get_candles", "arguments": "{\"market\":\"BTC\"}"}}],
        }}]});
        let mut messages = vec![user_turn(Provider::OpenRouter, "ctx", "btc?")];
        let round = chat_round(Provider::OpenRouter, &call, &mut messages).unwrap();
        assert_eq!(round.end, RoundEnd::Tools);
        assert_eq!(round.thoughts, vec!["look first".to_owned()]);
        assert_eq!(round.calls[0].input, json!({"market": "BTC"}));
        assert_eq!(messages[1], call["choices"][0]["message"]);
        assert!(transcript_ok(Provider::OpenRouter, &messages));

        // An error inside a 200, at the top or on the choice; none in an answer.
        let status = |body: Value| error_within(&body.to_string()).map(|s| s.as_u16());
        assert_eq!(status(json!({"error": {"code": 429}})), Some(429));
        assert_eq!(
            status(json!({"choices": [{"error": {"code": 503}}]})),
            Some(503)
        );
        assert_eq!(status(json!({"error": {"code": "odd"}})), Some(502));
        assert_eq!(status(json!({"error": null, "choices": [{}]})), None);
        assert_eq!(status(call), None);
        assert!(says_daily("Rate limit exceeded: free-models-per-day"));
        assert!(!says_daily("Rate limit exceeded: free-models-per-min"));
    }
}
