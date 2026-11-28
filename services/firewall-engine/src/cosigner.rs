use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use solana_hash::Hash;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_pubkey::{pubkey, Pubkey};
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

use crate::rpc::Rpc;
use crate::rules::Policy;

pub const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const MEMO_PROGRAM: Pubkey = pubkey!("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const INSTRUCTIONS: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");

pub struct Signing {
    pub program: Pubkey,
    pub authority: Pubkey,
    pub mint: Pubkey,
    pub vault_token: Pubkey,
    pub session: Pubkey,
    pub cosigner: Keypair,
}

#[derive(Deserialize)]
pub struct Spend {
    pub tx_id: String,
    pub agent_id: String,
    #[serde(deserialize_with = "read_pubkey")]
    pub vendor_address: Pubkey,
    pub vendor_name: String,
    pub amount_micro_usdc: u64,
    pub gl_code: String,
    pub intent_text: String,
    pub policy: Policy,
    pub whitelisted_gl_code: Option<String>,
    pub velocity_count_60s: u32,
    pub expires_at: Option<i64>,
    pub manual: bool,
    pub blink: bool,
}

fn read_pubkey<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Pubkey, D::Error> {
    let address = String::deserialize(deserializer)?;
    address.parse().map_err(serde::de::Error::custom)
}

#[derive(Serialize)]
pub struct Memo<'a> {
    v: u8,
    ag: &'a str,
    vn: &'a str,
    cat: &'a str,
    ih: String,
    id: &'a str,
}

#[derive(Serialize)]
pub struct Prepared {
    pub transaction: String,
    pub last_valid_block_height: u64,
}

impl Spend {
    pub fn digest(&self) -> [u8; 32] {
        Sha256::digest(self.intent_text.as_bytes()).into()
    }

    pub fn memo(&self) -> Memo<'_> {
        Memo {
            v: 1,
            ag: &self.agent_id,
            vn: &self.vendor_name,
            cat: &self.gl_code,
            ih: self
                .digest()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect(),
            id: &self.tx_id,
        }
    }
}

impl Signing {
    fn accounts(&self, agent_id: &str) -> (Pubkey, Pubkey) {
        let vault = Pubkey::find_program_address(
            &[b"treasury_vault", self.authority.as_ref()],
            &self.program,
        )
        .0;
        let policy = Pubkey::find_program_address(
            &[b"agent_policy", vault.as_ref(), agent_id.as_bytes()],
            &self.program,
        )
        .0;
        (vault, policy)
    }

    pub fn spend_transaction(&self, spend: &Spend) -> Result<Transaction, String> {
        let (vault, policy) = self.accounts(&spend.agent_id);
        let mut data = discriminator("execute_guarded_spend");
        data.extend(spend.amount_micro_usdc.to_le_bytes());
        write_string(&mut data, &spend.gl_code);
        data.extend(spend.digest());
        if let Some(expiry) = spend.expires_at {
            data.push(1);
            data.extend(expiry.to_le_bytes());
        } else {
            data.push(0);
        }
        let instructions = [
            Instruction {
                program_id: MEMO_PROGRAM,
                accounts: vec![],
                data: serde_json::to_vec(&spend.memo()).map_err(|e| e.to_string())?,
            },
            Instruction {
                program_id: self.program,
                accounts: vec![
                    AccountMeta::new_readonly(vault, false),
                    AccountMeta::new(policy, false),
                    AccountMeta::new_readonly(self.session, true),
                    AccountMeta::new_readonly(self.cosigner.pubkey(), true),
                    AccountMeta::new_readonly(self.mint, false),
                    AccountMeta::new(self.vault_token, false),
                    AccountMeta::new(spend.vendor_address, false),
                    AccountMeta::new_readonly(TOKEN_PROGRAM, false),
                    AccountMeta::new_readonly(INSTRUCTIONS, false),
                ],
                data,
            },
        ];
        let payer = if spend.blink {
            self.authority
        } else {
            self.session
        };
        Ok(Transaction::new_with_payer(&instructions, Some(&payer)))
    }

    pub async fn freeze(&self, rpc: &Rpc, agent_id: &str, reason: &str) -> Result<String, String> {
        let (vault, policy) = self.accounts(agent_id);
        let actor = self.cosigner.pubkey();
        let mut data = discriminator("emergency_freeze");
        write_string(&mut data, reason);
        let instructions = [Instruction {
            program_id: self.program,
            accounts: vec![
                AccountMeta::new_readonly(actor, true),
                AccountMeta::new_readonly(vault, false),
                AccountMeta::new(policy, false),
            ],
            data,
        }];
        let mut tx = Transaction::new_with_payer(&instructions, Some(&actor));
        let (hash, _) = latest_blockhash(rpc).await?;
        tx.try_sign(&[&self.cosigner], hash)
            .map_err(|e| e.to_string())?;
        let wire = encode(&tx)?;
        let result = rpc
            .call(
                "sendTransaction",
                serde_json::json!([wire, {
                    "encoding": "base64", "preflightCommitment": "confirmed"
                }]),
            )
            .await?;
        result
            .as_str()
            .map(str::to_owned)
            .ok_or("Missing freeze signature".to_owned())
    }

    pub fn sign_spend(
        &self,
        mut tx: Transaction,
        hash: Hash,
        height: u64,
    ) -> Result<Prepared, String> {
        tx.try_partial_sign(&[&self.cosigner], hash)
            .map_err(|e| e.to_string())?;
        Ok(Prepared {
            transaction: encode(&tx)?,
            last_valid_block_height: height,
        })
    }
}

pub async fn latest_blockhash(rpc: &Rpc) -> Result<(Hash, u64), String> {
    let result = rpc
        .call(
            "getLatestBlockhash",
            serde_json::json!([{ "commitment": "confirmed" }]),
        )
        .await?;
    let value = &result["value"];
    let hash = Hash::from_str(value["blockhash"].as_str().ok_or("Missing blockhash")?)
        .map_err(|e| e.to_string())?;
    let height = value["lastValidBlockHeight"]
        .as_u64()
        .ok_or("Missing last valid block height")?;
    Ok((hash, height))
}

pub fn encode(tx: &Transaction) -> Result<String, String> {
    bincode::serialize(tx)
        .map(|wire| STANDARD.encode(wire))
        .map_err(|e| e.to_string())
}

fn discriminator(instruction: &str) -> Vec<u8> {
    Sha256::digest(format!("global:{instruction}"))[..8].to_vec()
}

fn write_string(data: &mut Vec<u8>, value: &str) {
    data.extend((value.len() as u32).to_le_bytes());
    data.extend(value.as_bytes());
}
