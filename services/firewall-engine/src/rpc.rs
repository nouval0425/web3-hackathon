use serde_json::{json, Value};
use std::time::Duration;

#[derive(Clone)]
pub struct Rpc {
    url: String,
    client: reqwest::Client,
}

impl Rpc {
    pub fn new(url: String) -> Result<Self, reqwest::Error> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .build()?;
        Ok(Self { url, client })
    }

    pub async fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let response: Value = self
            .client
            .post(&self.url)
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }))
            .send()
            .await
            .map_err(|_| "Solana RPC is unavailable")?
            .error_for_status()
            .map_err(|_| "Solana RPC returned an HTTP error")?
            .json()
            .await
            .map_err(|_| "Solana RPC returned invalid JSON")?;
        response.get("result").cloned().ok_or_else(|| {
            let code = response["error"]["code"].as_i64().unwrap_or_default();
            format!("Solana RPC rejected {method} ({code})")
        })
    }
}
