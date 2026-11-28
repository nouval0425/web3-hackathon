use serde::{Deserialize, Serialize};

#[derive(Clone, Deserialize)]
pub struct Policy {
    pub frozen: bool,
    pub auto_approve_max: u64,
    pub hard_cap: u64,
    pub daily_cap: u64,
    pub daily_spent: u64,
    pub max_tx_per_minute: u32,
    pub allowed_gl_codes: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Reason {
    AgentFrozen,
    VelocityLimit,
    MaliciousCpi,
    BalanceDiffMismatch,
    ExceedsHardCap,
    UnwhitelistedVendor,
    UnauthorizedGlCode,
    AmountThreshold,
}

pub fn risk(policy: &Policy, amount: u64, velocity: u32) -> Option<Reason> {
    if policy.frozen {
        Some(Reason::AgentFrozen)
    } else if velocity > policy.max_tx_per_minute {
        Some(Reason::VelocityLimit)
    } else if amount > policy.hard_cap.min(200_000_000)
        || amount > policy.daily_cap.saturating_sub(policy.daily_spent)
    {
        Some(Reason::ExceedsHardCap)
    } else {
        None
    }
}

pub fn approval(policy: &Policy, amount: u64, gl_code: Option<&str>) -> Option<Reason> {
    match gl_code {
        None => Some(Reason::UnwhitelistedVendor),
        Some(code)
            if !policy
                .allowed_gl_codes
                .iter()
                .any(|allowed| allowed == code) =>
        {
            Some(Reason::UnauthorizedGlCode)
        }
        Some(_) if amount >= policy.auto_approve_max.min(10_000_000) => {
            Some(Reason::AmountThreshold)
        }
        Some(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_five_demo_scenarios_and_velocity() {
        let policy = Policy {
            frozen: false,
            auto_approve_max: 10_000_000,
            hard_cap: 200_000_000,
            daily_cap: 1_000_000_000,
            daily_spent: 0,
            max_tx_per_minute: 5,
            allowed_gl_codes: vec!["6110".to_owned(), "6120".to_owned()],
        };
        assert_eq!(risk(&policy, 4_500_000, 1), None);
        assert_eq!(approval(&policy, 4_500_000, Some("6110")), None);
        assert_eq!(
            approval(&policy, 10_000_000, Some("6120")),
            Some(Reason::AmountThreshold)
        );
        assert_eq!(
            approval(&policy, 8_000_000, Some("6140")),
            Some(Reason::UnauthorizedGlCode)
        );
        assert_eq!(
            approval(&policy, 15_000_000, None),
            Some(Reason::UnwhitelistedVendor)
        );
        assert_eq!(risk(&policy, 200_000_000, 5), None);
        assert_eq!(risk(&policy, 200_000_001, 1), Some(Reason::ExceedsHardCap));
        assert_eq!(risk(&policy, 4_500_000, 6), Some(Reason::VelocityLimit));
    }
}
