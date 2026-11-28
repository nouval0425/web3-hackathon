use serde_json::{json, Value};
use solana_transaction::Transaction;

use crate::{
    cosigner::{encode, Signing, Spend, TOKEN_PROGRAM},
    rpc::Rpc,
    rules::Reason,
};

pub struct Inspection {
    pub diff: u64,
    pub reason: Option<Reason>,
}

pub async fn inspect(
    rpc: &Rpc,
    signing: &Signing,
    spend: &Spend,
    tx: &Transaction,
) -> Result<Inspection, String> {
    let balance = rpc
        .call(
            "getTokenAccountBalance",
            json!([
                signing.vault_token.to_string(), {"commitment":"confirmed"}
            ]),
        )
        .await?;
    let previous: u64 = balance["value"]["amount"]
        .as_str()
        .ok_or("Vault balance is unavailable")?
        .parse()
        .map_err(|_| "Invalid vault balance")?;
    let slot = balance["context"]["slot"]
        .as_u64()
        .ok_or("Missing balance slot")?;
    let result = rpc
        .call(
            "simulateTransaction",
            json!([encode(tx)?, {
                "encoding":"base64", "sigVerify":false, "innerInstructions":true,
                "commitment":"confirmed", "minContextSlot":slot,
                "accounts": {"encoding":"jsonParsed", "addresses":[signing.vault_token.to_string()]}
            }]),
        )
        .await?;
    let value = result.get("value").ok_or("Missing simulation result")?;
    if !value
        .get("err")
        .ok_or("Missing simulation status")?
        .is_null()
    {
        let code = value["err"]["InstructionError"][1]["Custom"].as_u64();
        let reason = match code {
            Some(6000) => Reason::AgentFrozen,
            Some(6001 | 6002) => Reason::ExceedsHardCap,
            Some(1) => return Err("Insufficient USDC balance in Treasury Vault for this payment".to_owned()),
            Some(3012) => return Err("Vendor token account is not an initialized Devnet USDC token account".to_owned()),
            _ => {
                return Err(format!(
                    "The guarded transaction failed simulation: {}",
                    value["err"]
                ))
            }
        };
        return Ok(Inspection {
            diff: 0,
            reason: Some(reason),
        });
    }
    let after: u64 = value["accounts"][0]["data"]["parsed"]["info"]["tokenAmount"]["amount"]
        .as_str()
        .ok_or("Missing simulated treasury balance")?
        .parse()
        .map_err(|_| "Invalid simulated treasury balance")?;
    let source_index = tx
        .message
        .account_keys
        .iter()
        .position(|key| *key == signing.vault_token)
        .ok_or("Missing treasury in transaction")?;
    let before = value["preTokenBalances"]
        .as_array()
        .and_then(|balances| {
            balances
                .iter()
                .find(|balance| balance["accountIndex"].as_u64() == Some(source_index as u64))
                .and_then(|balance| balance["uiTokenAmount"]["amount"].as_str())
                .and_then(|amount| amount.parse::<u64>().ok())
        })
        .unwrap_or(previous);
    let diff = before.saturating_sub(after);
    let groups = value["innerInstructions"]
        .as_array()
        .ok_or("Missing simulated CPI trace")?;
    let calls: Vec<_> = groups
        .iter()
        .map(|group| {
            group["instructions"]
                .as_array()
                .ok_or("Invalid simulated CPI trace")
        })
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .flatten()
        .collect();
    if calls.len() != 1 || !expected_transfer(calls[0], tx, signing, spend) {
        return Ok(Inspection {
            diff,
            reason: Some(Reason::MaliciousCpi),
        });
    }
    if diff != spend.amount_micro_usdc {
        return Ok(Inspection {
            diff,
            reason: Some(Reason::BalanceDiffMismatch),
        });
    }
    Ok(Inspection { diff, reason: None })
}

fn expected_transfer(call: &Value, tx: &Transaction, signing: &Signing, spend: &Spend) -> bool {
    if call.get("parsed").is_some() {
        let info = &call["parsed"]["info"];
        return call["programId"].as_str() == Some(&TOKEN_PROGRAM.to_string())
            && call["parsed"]["type"].as_str() == Some("transferChecked")
            && info["source"].as_str() == Some(&signing.vault_token.to_string())
            && info["mint"].as_str() == Some(&signing.mint.to_string())
            && info["destination"].as_str() == Some(&spend.vendor_address.to_string())
            && info["tokenAmount"]["amount"].as_str()
                == Some(&spend.amount_micro_usdc.to_string())
            && info["tokenAmount"]["decimals"].as_u64() == Some(6);
    }

    let lookup = |value: &Value| {
        value
            .as_u64()
            .and_then(|index| tx.message.account_keys.get(index as usize))
    };
    let program_matches = lookup(&call["programIdIndex"]) == Some(&TOKEN_PROGRAM);
    let mut expected_data = vec![12];
    expected_data.extend(spend.amount_micro_usdc.to_le_bytes());
    expected_data.push(6);
    let data_matches = call["data"]
        .as_str()
        .and_then(|data| bs58::decode(data).into_vec().ok())
        == Some(expected_data);
    let accounts_match = lookup(&call["accounts"][0]) == Some(&signing.vault_token)
        && lookup(&call["accounts"][1]) == Some(&signing.mint)
        && lookup(&call["accounts"][2]) == Some(&spend.vendor_address);
    program_matches && data_matches && accounts_match
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::Policy;
    use solana_keypair::Keypair;
    use solana_pubkey::Pubkey;

    fn sample_context() -> (Signing, Spend, Transaction) {
        let signing = Signing {
            program: Pubkey::new_unique(),
            authority: Pubkey::new_unique(),
            mint: Pubkey::new_unique(),
            vault_token: Pubkey::new_unique(),
            session: Pubkey::new_unique(),
            cosigner: Keypair::new(),
        };
        let spend = Spend {
            tx_id: "00000000-0000-0000-0000-000000000001".into(),
            agent_id: "spendguard-agent-01".into(),
            vendor_address: Pubkey::new_unique(),
            vendor_name: "Helius RPC Node".into(),
            amount_micro_usdc: 4_500_000,
            gl_code: "6110".into(),
            intent_text: "Pay Helius".into(),
            policy: Policy {
                frozen: false,
                auto_approve_max: 10_000_000,
                hard_cap: 200_000_000,
                daily_cap: 1_000_000_000,
                daily_spent: 0,
                max_tx_per_minute: 5,
                allowed_gl_codes: vec!["6110".into()],
            },
            whitelisted_gl_code: Some("6110".into()),
            velocity_count_60s: 1,
            manual: false,
            blink: false,
            expires_at: None,
        };
        let tx = signing.spend_transaction(&spend).unwrap();
        (signing, spend, tx)
    }

    #[test]
    fn accepts_devnet_json_parsed_transfer_checked() {
        let (signing, spend, tx) = sample_context();
        let parsed_call = json!({
            "program": "spl-token",
            "programId": TOKEN_PROGRAM.to_string(),
            "parsed": {
                "type": "transferChecked",
                "info": {
                    "source": signing.vault_token.to_string(),
                    "mint": signing.mint.to_string(),
                    "destination": spend.vendor_address.to_string(),
                    "tokenAmount": { "amount": "4500000", "decimals": 6 }
                }
            }
        });
        assert!(expected_transfer(&parsed_call, &tx, &signing, &spend));

        let bad_type = json!({
            "program": "spl-token",
            "programId": TOKEN_PROGRAM.to_string(),
            "parsed": { "type": "setAuthority", "info": {} }
        });
        assert!(!expected_transfer(&bad_type, &tx, &signing, &spend));
    }
}
