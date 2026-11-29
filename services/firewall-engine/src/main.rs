mod cosigner;
mod rpc;
mod rules;
mod simulator;

use axum::{
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use cosigner::{latest_blockhash, Signing, Spend};
use rpc::Rpc;
use rules::Reason;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use solana_keypair::{read_keypair_file, Keypair};
use solana_signer::Signer;
use std::{
    env,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use subtle::ConstantTimeEq;

struct App {
    rpc: Rpc,
    signing: Signing,
    auth: [u8; 32],
}

type ApiResult = Result<Json<Value>, (StatusCode, Json<Value>)>;

fn load_dotenv() {
    let Ok(contents) = std::fs::read_to_string(".env") else {
        return;
    };
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = trimmed.split_once('=') {
            let key = key.trim();
            let value = value.trim().trim_matches('"').trim_matches('\'');
            if !key.is_empty() && env::var_os(key).is_none() {
                env::set_var(key, value);
            }
        }
    }
}

fn parse_keypair_json(raw: &str) -> Result<Keypair, Box<dyn std::error::Error>> {
    let bytes: Vec<u8> = serde_json::from_str(raw.trim())
        .map_err(|_| "FIREWALL_COSIGNER_KEYPAIR_JSON must be a JSON array of 64 bytes")?;
    if bytes.len() != 64 {
        return Err("FIREWALL_COSIGNER_KEYPAIR_JSON must contain exactly 64 bytes".into());
    }
    Keypair::try_from(bytes.as_slice())
        .map_err(|_| "FIREWALL_COSIGNER_KEYPAIR_JSON is not a valid Solana keypair".into())
}

fn required_env(name: &str) -> Result<String, Box<dyn std::error::Error>> {
    match env::var(name) {
        Ok(value) if !value.trim().is_empty() => Ok(value),
        _ => Err(format!("Missing required environment variable: {name}").into()),
    }
}

fn load_cosigner_keypair() -> Result<Keypair, Box<dyn std::error::Error>> {
    if let Ok(raw) = env::var("FIREWALL_COSIGNER_KEYPAIR_JSON") {
        if !raw.trim().is_empty() {
            return parse_keypair_json(&raw);
        }
    }
    let path = env::var("FIREWALL_COSIGNER_KEYPAIR_FILE").map_err(|_| {
        "Missing required environment variable: set FIREWALL_COSIGNER_KEYPAIR_JSON or FIREWALL_COSIGNER_KEYPAIR_FILE"
    })?;
    read_keypair_file(path)
        .map_err(|_| "Unable to read the firewall co-signer keypair".into())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    load_dotenv();
    let rpc = Rpc::new(
        env::var("SOLANA_RPC_URL").unwrap_or_else(|_| "https://api.devnet.solana.com".into()),
    )?;
    if rpc.call("getGenesisHash", json!([])).await?
        != json!("EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG")
    {
        return Err("The firewall requires a Solana Devnet RPC".into());
    }
    let signing = Signing {
        program: required_env("SPENDGUARD_PROGRAM_ID")?.parse()?,
        authority: required_env("CFO_WALLET_PUBKEY")?.parse()?,
        mint: required_env("USDC_MINT")?.parse()?,
        vault_token: required_env("TREASURY_USDC_TOKEN_ACCOUNT")?.parse()?,
        session: required_env("AGENT_SESSION_PUBKEY")?.parse()?,
        cosigner: load_cosigner_keypair()?,
    };
    if signing.session == signing.cosigner.pubkey()
        || signing.authority == signing.session
        || signing.authority == signing.cosigner.pubkey()
    {
        return Err("The CFO, session and firewall keys must be distinct".into());
    }
    let token = required_env("FIREWALL_INTERNAL_TOKEN")?;
    if token.len() < 32 {
        return Err("FIREWALL_INTERNAL_TOKEN must contain at least 32 characters".into());
    }
    let app = Router::new()
        .route("/health", get(|| async { Json(json!({"status":"ok"})) }))
        .route("/inspect-and-sign", post(inspect_and_sign))
        .route("/freeze", post(freeze))
        .layer(DefaultBodyLimit::max(8 * 1024))
        .with_state(Arc::new(App {
            rpc,
            signing,
            auth: Sha256::digest(token).into(),
        }));
    let address = env::var("FIREWALL_BIND").unwrap_or_else(|_| match env::var("PORT") {
        Ok(port) if !port.trim().is_empty() => format!("0.0.0.0:{}", port.trim()),
        _ => "127.0.0.1:8081".into(),
    });
    let listener = tokio::net::TcpListener::bind(&address).await?;
    println!("SpendGuard firewall engine listening on http://{address}");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn inspect_and_sign(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(spend): Json<Spend>,
) -> ApiResult {
    authorize(&app, &headers)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| unavailable("Clock is unavailable"))?
        .as_secs() as i64;
    let valid_gl = spend.gl_code.len() == 4
        && spend.gl_code.starts_with('6')
        && spend.gl_code.bytes().all(|byte| byte.is_ascii_digit());
    if !(1..=32).contains(&spend.agent_id.len())
        || !(1..=80).contains(&spend.vendor_name.len())
        || !(1..=2000).contains(&spend.intent_text.len())
        || spend.tx_id.len() != 36
        || !valid_gl
        || spend.amount_micro_usdc == 0
        || spend.blink && !spend.manual
        || spend.manual
            && !spend
                .expires_at
                .is_some_and(|expiry| expiry > now && expiry <= now + 600)
    {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Invalid or expired spend request",
        ));
    }

    if let Some(reason) = rules::risk(
        &spend.policy,
        spend.amount_micro_usdc,
        spend.velocity_count_60s,
    ) {
        return Ok(Json(verdict("HARD_BLOCK", Some(reason), 0, false)));
    }
    let (hash, height) = latest_blockhash(&app.rpc).await.map_err(unavailable)?;
    let mut tx = app.signing.spend_transaction(&spend).map_err(unavailable)?;
    tx.message.recent_blockhash = hash;
    let inspection = simulator::inspect(&app.rpc, &app.signing, &spend, &tx)
        .await
        .map_err(unavailable)?;
    if let Some(reason) = inspection.reason {
        return Ok(Json(verdict(
            "HARD_BLOCK",
            Some(reason),
            inspection.diff,
            false,
        )));
    }

    if !spend.manual {
        if let Some(reason) = rules::approval(
            &spend.policy,
            spend.amount_micro_usdc,
            spend.whitelisted_gl_code.as_deref(),
        ) {
            return Ok(Json(verdict(
                "SOFT_BLOCK",
                Some(reason),
                inspection.diff,
                true,
            )));
        }
        if spend.whitelisted_gl_code.as_deref() != Some(spend.gl_code.as_str()) {
            return Err(error(
                StatusCode::BAD_REQUEST,
                "GL code does not match vendor policy",
            ));
        }
    }
    let prepared = app
        .signing
        .sign_spend(tx, hash, height)
        .map_err(unavailable)?;
    let mut result = verdict("READY", None, inspection.diff, true);
    result["prepared"] = json!(prepared);
    Ok(Json(result))
}

fn verdict(status: &str, reason: Option<Reason>, diff: u64, cpi_safe: bool) -> Value {
    json!({ "status":status, "reason":reason, "simulated_micro_usdc":diff, "cpi_safe":cpi_safe })
}

#[derive(Deserialize)]
struct Freeze {
    agent_id: String,
    reason: String,
}

async fn freeze(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(freeze): Json<Freeze>,
) -> ApiResult {
    authorize(&app, &headers)?;
    if !(1..=32).contains(&freeze.agent_id.len()) || !(1..=128).contains(&freeze.reason.len()) {
        return Err(error(StatusCode::BAD_REQUEST, "Invalid freeze request"));
    }
    let signature = app
        .signing
        .freeze(&app.rpc, &freeze.agent_id, &freeze.reason)
        .await
        .map_err(unavailable)?;
    Ok(Json(json!({"signature":signature})))
}

fn authorize(app: &App, headers: &HeaderMap) -> Result<(), (StatusCode, Json<Value>)> {
    let token = headers
        .get("authorization")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or_default();
    let digest: [u8; 32] = Sha256::digest(token).into();
    if !bool::from(app.auth.ct_eq(&digest)) {
        return Err(error(
            StatusCode::UNAUTHORIZED,
            "Invalid firewall credentials",
        ));
    }
    Ok(())
}

fn unavailable(message: impl Into<String>) -> (StatusCode, Json<Value>) {
    error(StatusCode::BAD_GATEWAY, message)
}

fn error(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({"error": message.into()})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_inline_json_keypair_and_rejects_bad_length() {
        let generated = Keypair::new();
        let encoded = serde_json::to_string(&generated.to_bytes().to_vec()).unwrap();
        let parsed = parse_keypair_json(&encoded).unwrap();
        assert_eq!(parsed.pubkey(), generated.pubkey());
        assert!(parse_keypair_json("[1,2,3]").is_err());
        assert!(parse_keypair_json("not-json").is_err());
    }
}
