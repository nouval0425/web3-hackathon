use anchor_lang::{
    prelude::*,
    solana_program::sysvar::instructions::{
        load_current_index_checked, load_instruction_at_checked, ID as INSTRUCTIONS_ID,
    },
};
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

declare_id!("HULQafVdttGWDJD5tFYAkcNQBmSj3ppVh55iRcRwVxeP");

const MEMO_PROGRAM: Pubkey =
    anchor_lang::solana_program::pubkey!("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const MAX_HARD_CAP: u64 = 200_000_000;
const USDC_DECIMALS: u8 = 6;

#[program]
pub mod spendguard_guard {
    use super::*;

    pub fn initialize_vault(
        ctx: Context<InitializeVault>,
        firewall_cosigner: Pubkey,
    ) -> Result<()> {
        require!(
            firewall_cosigner != Pubkey::default(),
            SpendGuardError::InvalidPolicy
        );
        ctx.accounts.treasury_vault.set_inner(TreasuryVault {
            authority: ctx.accounts.authority.key(),
            firewall_cosigner,
            usdc_mint: ctx.accounts.usdc_mint.key(),
            usdc_token_account: ctx.accounts.usdc_token_account.key(),
            global_paused: false,
            bump: ctx.bumps.treasury_vault,
        });
        Ok(())
    }

    pub fn upsert_agent_policy(
        ctx: Context<UpsertAgentPolicy>,
        agent_id: String,
        session_signer: Pubkey,
        cost_center: String,
        hard_cap_per_tx_usdc: u64,
        daily_cap_usdc: u64,
    ) -> Result<()> {
        require!(
            !agent_id.is_empty()
                && agent_id.len() <= 32
                && !cost_center.is_empty()
                && cost_center.len() <= 16
                && session_signer != Pubkey::default()
                && session_signer != ctx.accounts.treasury_vault.firewall_cosigner
                && (1..=MAX_HARD_CAP).contains(&hard_cap_per_tx_usdc)
                && daily_cap_usdc >= hard_cap_per_tx_usdc,
            SpendGuardError::InvalidPolicy
        );
        let policy = &mut ctx.accounts.agent_policy;
        let day = current_day(Clock::get()?.unix_timestamp);
        if policy.treasury_vault == Pubkey::default() {
            policy.treasury_vault = ctx.accounts.treasury_vault.key();
            policy.agent_id = agent_id;
            policy.last_reset_day = day;
            policy.bump = ctx.bumps.agent_policy;
        }
        policy.session_signer = session_signer;
        policy.cost_center = cost_center;
        policy.hard_cap_per_tx_usdc = hard_cap_per_tx_usdc;
        policy.daily_cap_usdc = daily_cap_usdc;
        Ok(())
    }

    pub fn execute_guarded_spend(
        ctx: Context<ExecuteGuardedSpend>,
        amount_usdc: u64,
        gl_code: String,
        intent_hash: [u8; 32],
        expires_at: Option<i64>,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            expires_at.map_or(true, |expiry| now < expiry),
            SpendGuardError::ApprovalExpired
        );
        require!(
            gl_code.len() == 4
                && gl_code.starts_with('6')
                && gl_code.bytes().all(|c| c.is_ascii_digit()),
            SpendGuardError::InvalidGlCode
        );
        let vault = &ctx.accounts.treasury_vault;
        let policy = &mut ctx.accounts.agent_policy;
        policy.record_spend(vault.global_paused, amount_usdc, current_day(now))?;
        require_memo(&ctx.accounts.instructions_sysvar.to_account_info())?;

        let signer_seeds: &[&[&[u8]]] =
            &[&[b"treasury_vault", vault.authority.as_ref(), &[vault.bump]]];
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.usdc_token_account.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to: ctx.accounts.vendor_token_account.to_account_info(),
                    authority: vault.to_account_info(),
                },
                signer_seeds,
            ),
            amount_usdc,
            USDC_DECIMALS,
        )?;

        emit!(SpendSettledEvent {
            agent_id: policy.agent_id.clone(),
            vendor: ctx.accounts.vendor_token_account.key(),
            amount_usdc,
            gl_code,
            intent_hash,
            timestamp: now,
        });
        Ok(())
    }

    pub fn emergency_freeze(ctx: Context<ManageAgent>, reason: String) -> Result<()> {
        let vault = &ctx.accounts.treasury_vault;
        let actor = ctx.accounts.actor.key();
        require!(
            actor == vault.authority || actor == vault.firewall_cosigner,
            SpendGuardError::Unauthorized
        );
        require!(
            !reason.is_empty() && reason.len() <= 128,
            SpendGuardError::InvalidPolicy
        );
        ctx.accounts.agent_policy.is_frozen = true;
        emit!(AgentFrozenEvent {
            agent_id: ctx.accounts.agent_policy.agent_id.clone(),
            actor,
            reason,
        });
        Ok(())
    }

    pub fn unfreeze_agent(ctx: Context<ManageAgent>) -> Result<()> {
        require_keys_eq!(
            ctx.accounts.actor.key(),
            ctx.accounts.treasury_vault.authority,
            SpendGuardError::Unauthorized
        );
        ctx.accounts.agent_policy.is_frozen = false;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + TreasuryVault::INIT_SPACE,
        seeds = [b"treasury_vault", authority.key().as_ref()], bump)]
    pub treasury_vault: Account<'info, TreasuryVault>,
    #[account(constraint = usdc_mint.decimals == USDC_DECIMALS @ SpendGuardError::InvalidMint)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(token::mint = usdc_mint, token::authority = treasury_vault,
        constraint = usdc_token_account.delegate.is_none() @ SpendGuardError::InvalidVaultTokenAccount,
        constraint = usdc_token_account.close_authority.is_none() @ SpendGuardError::InvalidVaultTokenAccount)]
    pub usdc_token_account: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(agent_id: String)]
pub struct UpsertAgentPolicy<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(has_one = authority)]
    pub treasury_vault: Account<'info, TreasuryVault>,
    #[account(init_if_needed, payer = authority, space = 8 + AgentPolicy::INIT_SPACE,
        seeds = [b"agent_policy", treasury_vault.key().as_ref(), agent_id.as_bytes()], bump)]
    pub agent_policy: Account<'info, AgentPolicy>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ExecuteGuardedSpend<'info> {
    #[account(
        seeds = [b"treasury_vault", treasury_vault.authority.as_ref()], bump = treasury_vault.bump,
        has_one = firewall_cosigner, has_one = usdc_mint, has_one = usdc_token_account)]
    pub treasury_vault: Account<'info, TreasuryVault>,
    #[account(mut, has_one = treasury_vault,
        constraint = agent_policy.session_signer == agent_session_signer.key() @ SpendGuardError::Unauthorized)]
    pub agent_policy: Account<'info, AgentPolicy>,
    pub agent_session_signer: Signer<'info>,
    pub firewall_cosigner: Signer<'info>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(mut, token::mint = usdc_mint, token::authority = treasury_vault)]
    pub usdc_token_account: Account<'info, TokenAccount>,
    #[account(mut, token::mint = usdc_mint,
        constraint = vendor_token_account.key() != usdc_token_account.key() @ SpendGuardError::InvalidVaultTokenAccount)]
    pub vendor_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Anchor checks the address, and the Solana instruction loader checks the sysvar.
    #[account(address = INSTRUCTIONS_ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ManageAgent<'info> {
    pub actor: Signer<'info>,
    pub treasury_vault: Account<'info, TreasuryVault>,
    #[account(mut, has_one = treasury_vault)]
    pub agent_policy: Account<'info, AgentPolicy>,
}

#[account]
#[derive(InitSpace)]
pub struct TreasuryVault {
    pub authority: Pubkey,
    pub firewall_cosigner: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdc_token_account: Pubkey,
    pub global_paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct AgentPolicy {
    pub treasury_vault: Pubkey,
    #[max_len(32)]
    pub agent_id: String,
    pub session_signer: Pubkey,
    #[max_len(16)]
    pub cost_center: String,
    pub hard_cap_per_tx_usdc: u64,
    pub daily_cap_usdc: u64,
    pub daily_spent_usdc: u64,
    pub last_reset_day: i64,
    pub is_frozen: bool,
    pub bump: u8,
}

impl AgentPolicy {
    fn record_spend(&mut self, paused: bool, amount_usdc: u64, day: i64) -> Result<()> {
        require!(!paused && !self.is_frozen, SpendGuardError::AgentFrozen);
        require!(amount_usdc > 0, SpendGuardError::InvalidAmount);
        require!(
            amount_usdc <= self.hard_cap_per_tx_usdc && amount_usdc <= MAX_HARD_CAP,
            SpendGuardError::ExceedsAtomicHardCap
        );
        let spent = if day > self.last_reset_day {
            0
        } else {
            self.daily_spent_usdc
        };
        let spent = spent
            .checked_add(amount_usdc)
            .ok_or(SpendGuardError::ExceedsDailyCap)?;
        require!(
            spent <= self.daily_cap_usdc,
            SpendGuardError::ExceedsDailyCap
        );
        self.daily_spent_usdc = spent;
        self.last_reset_day = self.last_reset_day.max(day);
        Ok(())
    }
}

fn current_day(timestamp: i64) -> i64 {
    timestamp.div_euclid(86_400)
}

fn require_memo(sysvar: &AccountInfo) -> Result<()> {
    let current = load_current_index_checked(sysvar)? as usize;
    for index in 0..current {
        let instruction = load_instruction_at_checked(index, sysvar)?;
        if instruction.program_id == MEMO_PROGRAM && !instruction.data.is_empty() {
            return Ok(());
        }
    }
    err!(SpendGuardError::MissingMemo)
}

#[event]
pub struct SpendSettledEvent {
    pub agent_id: String,
    pub vendor: Pubkey,
    pub amount_usdc: u64,
    pub gl_code: String,
    pub intent_hash: [u8; 32],
    pub timestamp: i64,
}

#[event]
pub struct AgentFrozenEvent {
    pub agent_id: String,
    pub actor: Pubkey,
    pub reason: String,
}

#[error_code]
pub enum SpendGuardError {
    #[msg("The agent or treasury is frozen")]
    AgentFrozen,
    #[msg("The spend exceeds the transaction hard cap")]
    ExceedsAtomicHardCap,
    #[msg("The spend exceeds the agent's daily cap")]
    ExceedsDailyCap,
    #[msg("The transaction requires a preceding SPL Memo")]
    MissingMemo,
    #[msg("The signer is not authorized")]
    Unauthorized,
    #[msg("Invalid agent policy")]
    InvalidPolicy,
    #[msg("The treasury mint must have six decimals")]
    InvalidMint,
    #[msg("Invalid vault or recipient token account")]
    InvalidVaultTokenAccount,
    #[msg("The amount must be positive")]
    InvalidAmount,
    #[msg("The GL code must be a four-digit expense code")]
    InvalidGlCode,
    #[msg("The approval has expired")]
    ApprovalExpired,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy() -> AgentPolicy {
        AgentPolicy {
            treasury_vault: Pubkey::new_unique(),
            agent_id: "spendguard-agent-01".to_owned(),
            session_signer: Pubkey::new_unique(),
            cost_center: "CC-ENG".to_owned(),
            hard_cap_per_tx_usdc: MAX_HARD_CAP,
            daily_cap_usdc: 1_000_000_000,
            daily_spent_usdc: 0,
            last_reset_day: 1,
            is_frozen: false,
            bump: 255,
        }
    }

    #[test]
    fn rejects_missing_firewall_signature() {
        let key = Pubkey::new_unique();
        let owner = Pubkey::new_unique();
        let mut lamports = 0;
        let mut data = [];
        let account = AccountInfo::new(
            &key,
            false,
            false,
            &mut lamports,
            &mut data,
            &owner,
            false,
            0,
        );
        assert!(Signer::try_from(&account).is_err());
    }

    #[test]
    fn hard_cap_rejection_preserves_running_total() {
        let mut policy = policy();
        assert_eq!(
            policy.record_spend(false, MAX_HARD_CAP + 1, 1),
            err!(SpendGuardError::ExceedsAtomicHardCap)
        );
        assert_eq!(policy.daily_spent_usdc, 0);
    }

    #[test]
    fn frozen_agent_cannot_spend() {
        let mut policy = policy();
        policy.is_frozen = true;
        assert_eq!(
            policy.record_spend(false, 1, 1),
            err!(SpendGuardError::AgentFrozen)
        );
        assert_eq!(policy.daily_spent_usdc, 0);
    }

    #[test]
    fn daily_cap_resets_on_next_utc_day() {
        let mut policy = policy();
        policy.daily_spent_usdc = policy.daily_cap_usdc;
        assert_eq!(
            policy.record_spend(false, 1, 1),
            err!(SpendGuardError::ExceedsDailyCap)
        );
        assert!(policy.record_spend(false, 1, 2).is_ok());
        assert_eq!(policy.daily_spent_usdc, 1);
        assert_eq!(policy.last_reset_day, 2);
    }
}
