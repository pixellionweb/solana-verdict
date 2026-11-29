//! Verdict — verifiable resolution for pm-AMM markets.
//!
//! This is the **E0.4 CPI spike** version of the program: two instructions that
//! prove the whole thesis end to end on a live pm-AMM deployment.
//!
//!   1. `spike_create` — creates a pm-AMM market whose `authority` is Verdict's
//!      `["authority"]` PDA, using `invoke_signed` for the CPI.
//!   2. `spike_resolve` — resolves that market from the same PDA with
//!      `invoke_signed`; pm-AMM itself checks `market.authority == signer`.
//!
//! If both pass, nobody except this program can resolve such a market, which is
//! the core claim of the product (see docs/03-architecture.md).
//!
//! Two non-obvious constraints discovered from the pm-AMM source:
//!   * `initialize_market` takes the market `authority` as the **rent payer**
//!     for the market, both mints, the vault and two Metaplex metadata
//!     accounts. The PDA must therefore be a plain system account funded with
//!     lamports first — do NOT `init` a data account at the same address.
//!   * The metadata CPIs inside pm-AMM are signed by the pm-AMM **Market PDA**
//!     (mint authority), not by our authority, so we only need to pass the
//!     canonical Metaplex metadata PDAs.
//!
//! P1 replaces the spike instructions with `create_market` / `post_attestation` /
//! `dispute` / `finalize` and the Spec/Attestation accounts, keeping the same
//! CPI plumbing.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke,
    program::invoke_signed,
    system_instruction,
};

declare_id!("9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ");

/// pm-AMM program id (same on devnet and mainnet).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Metaplex Token Metadata program id (canonical, same on every cluster).
pub const METAPLEX_PROGRAM_ID: Pubkey = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/// SPL Token program id.
pub const SPL_TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
/// Rent sysvar account id (the account pm-AMM expects in `rent`).
pub const RENT_SYSVAR_ID: Pubkey = pubkey!("SysvarRent111111111111111111111111111111111");

/// Anchor instruction discriminators, taken from the pm-AMM IDL and verified as
/// sha256("global:<name>")[0..8]. Hardcoded so the CPI data does not depend on
/// the pm-AMM crate version.
const INITIALIZE_MARKET_DISC: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const RESOLVE_MARKET_DISC: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

const AUTHORITY_SEED: &[u8] = b"authority";
const MARKET_SEED: &[u8] = b"market";
const YES_MINT_SEED: &[u8] = b"yes_mint";
const NO_MINT_SEED: &[u8] = b"no_mint";
const VAULT_SEED: &[u8] = b"vault";
const METADATA_SEED: &[u8] = b"metadata";

/// Lamports kept on the authority PDA. pm-AMM spends ~0.04 SOL per market on
/// rent; the remainder is a safety margin (and is not reclaimed in the spike).
const AUTHORITY_TARGET_LAMPORTS: u64 = 60_000_000; // 0.06 SOL

#[program]
pub mod verdict {
    use super::*;

    /// Create a pm-AMM market with `authority = Verdict PDA`.
    ///
    /// Accounts are validated against the seeds pm-AMM itself enforces, so a
    /// caller cannot smuggle a market with a different authority into the CPI.
    pub fn spike_create(
        ctx: Context<SpikeCreate>,
        market_id: u64,
        end_ts: i64,
        name: String,
        initial_price_bps: u16,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(end_ts > now + 300, VerdictError::MarketTooShort);
        require!(
            !name.is_empty() && name.len() <= 64,
            VerdictError::InvalidName
        );

        let pm_amm = ctx.accounts.pm_amm_program.key();
        require_keys_eq!(pm_amm, PM_AMM_PROGRAM_ID, VerdictError::WrongPmAmmProgram);
        require_keys_eq!(
            ctx.accounts.token_metadata_program.key(),
            METAPLEX_PROGRAM_ID,
            VerdictError::WrongMetadataProgram
        );
        require_keys_eq!(
            ctx.accounts.token_program.key(),
            SPL_TOKEN_PROGRAM_ID,
            VerdictError::WrongTokenProgram
        );
        require_keys_eq!(
            ctx.accounts.rent.key(),
            RENT_SYSVAR_ID,
            VerdictError::WrongRentSysvar
        );

        // --- derive and check every PDA the CPI touches -------------------
        let (authority, authority_bump) =
            Pubkey::find_program_address(&[AUTHORITY_SEED], ctx.program_id);
        require_keys_eq!(
            ctx.accounts.authority.key(),
            authority,
            VerdictError::InvalidAuthority
        );

        let (market, _) = Pubkey::find_program_address(
            &[MARKET_SEED, &market_id.to_le_bytes()],
            &pm_amm,
        );
        require_keys_eq!(ctx.accounts.market.key(), market, VerdictError::InvalidMarket);

        let (yes_mint, _) =
            Pubkey::find_program_address(&[YES_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(
            ctx.accounts.yes_mint.key(),
            yes_mint,
            VerdictError::InvalidYesMint
        );

        let (no_mint, _) =
            Pubkey::find_program_address(&[NO_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(
            ctx.accounts.no_mint.key(),
            no_mint,
            VerdictError::InvalidNoMint
        );

        let (vault, _) = Pubkey::find_program_address(&[VAULT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(ctx.accounts.vault.key(), vault, VerdictError::InvalidVault);

        let (yes_metadata, _) = Pubkey::find_program_address(
            &[METADATA_SEED, METAPLEX_PROGRAM_ID.as_ref(), yes_mint.as_ref()],
            &METAPLEX_PROGRAM_ID,
        );
        require_keys_eq!(
            ctx.accounts.yes_metadata.key(),
            yes_metadata,
            VerdictError::InvalidYesMetadata
        );

        let (no_metadata, _) = Pubkey::find_program_address(
            &[METADATA_SEED, METAPLEX_PROGRAM_ID.as_ref(), no_mint.as_ref()],
            &METAPLEX_PROGRAM_ID,
        );
        require_keys_eq!(
            ctx.accounts.no_metadata.key(),
            no_metadata,
            VerdictError::InvalidNoMetadata
        );

        // --- fund the PDA: it is pm-AMM's rent payer ----------------------
        let current = ctx.accounts.authority.to_account_info().lamports();
        if current < AUTHORITY_TARGET_LAMPORTS {
            let top_up = AUTHORITY_TARGET_LAMPORTS - current;
            let ix = system_instruction::transfer(
                &ctx.accounts.payer.key(),
                &authority,
                top_up,
            );
            invoke(
                &ix,
                &[
                    ctx.accounts.payer.to_account_info(),
                    ctx.accounts.authority.to_account_info(),
                    ctx.accounts.system_program.to_account_info(),
                ],
            )?;
        }

        // --- Borsh: discriminator ++ (u64, i64, string, u16) --------------
        let mut data = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
        data.extend_from_slice(&INITIALIZE_MARKET_DISC);
        data.extend_from_slice(&market_id.to_le_bytes());
        data.extend_from_slice(&end_ts.to_le_bytes());
        data.extend_from_slice(&(name.len() as u32).to_le_bytes());
        data.extend_from_slice(name.as_bytes());
        data.extend_from_slice(&initial_price_bps.to_le_bytes());

        let accounts_meta = vec![
            AccountMeta::new(authority, true),
            AccountMeta::new(market, false),
            AccountMeta::new_readonly(ctx.accounts.collateral_mint.key(), false),
            AccountMeta::new(yes_mint, false),
            AccountMeta::new(no_mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new(yes_metadata, false),
            AccountMeta::new(no_metadata, false),
            AccountMeta::new_readonly(METAPLEX_PROGRAM_ID, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(SPL_TOKEN_PROGRAM_ID, false),
            AccountMeta::new_readonly(ctx.accounts.rent.key(), false),
        ];

        let ix = Instruction {
            program_id: pm_amm,
            accounts: accounts_meta,
            data,
        };

        let account_infos = [
            ctx.accounts.authority.to_account_info(),
            ctx.accounts.market.to_account_info(),
            ctx.accounts.collateral_mint.to_account_info(),
            ctx.accounts.yes_mint.to_account_info(),
            ctx.accounts.no_mint.to_account_info(),
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.yes_metadata.to_account_info(),
            ctx.accounts.no_metadata.to_account_info(),
            ctx.accounts.token_metadata_program.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
            ctx.accounts.rent.to_account_info(),
        ];

        invoke_signed(
            &ix,
            &account_infos,
            &[&[AUTHORITY_SEED, &[authority_bump]]],
        )?;

        msg!(
            "Verdict: market {} created by PDA {}",
            market_id,
            authority
        );
        Ok(())
    }

    /// Resolve a Verdict-created market from the PDA. pm-AMM checks
    /// `market.authority == signer`, so this only works for markets our PDA owns.
    pub fn spike_resolve(ctx: Context<SpikeResolve>, winning_side: u8) -> Result<()> {
        require!(winning_side <= 1, VerdictError::InvalidOutcome);

        let pm_amm = ctx.accounts.pm_amm_program.key();
        require_keys_eq!(pm_amm, PM_AMM_PROGRAM_ID, VerdictError::WrongPmAmmProgram);

        let (authority, authority_bump) =
            Pubkey::find_program_address(&[AUTHORITY_SEED], ctx.program_id);
        require_keys_eq!(
            ctx.accounts.authority.key(),
            authority,
            VerdictError::InvalidAuthority
        );

        let mut data = Vec::with_capacity(9);
        data.extend_from_slice(&RESOLVE_MARKET_DISC);
        // pm-AMM `Side` enum: Yes = 0, No = 1.
        data.push(winning_side);

        let ix = Instruction {
            program_id: pm_amm,
            accounts: vec![
                AccountMeta::new_readonly(authority, true),
                AccountMeta::new(ctx.accounts.market.key(), false),
            ],
            data,
        };

        invoke_signed(
            &ix,
            &[
                ctx.accounts.authority.to_account_info(),
                ctx.accounts.market.to_account_info(),
            ],
            &[&[AUTHORITY_SEED, &[authority_bump]]],
        )?;

        msg!(
            "Verdict: market {} resolved as {} by PDA {}",
            ctx.accounts.market.key(),
            winning_side,
            authority
        );
        Ok(())
    }
}

#[derive(Accounts)]
pub struct SpikeCreate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: Verdict authority PDA. Must stay a system-owned account: pm-AMM
    /// uses it as the rent payer, so we only transfer lamports into it.
    #[account(mut)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market PDA, created by the CPI.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: pm-AMM YES mint PDA, created by the CPI.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM NO mint PDA, created by the CPI.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM vault PDA, created by the CPI.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: Metaplex metadata PDA for the YES mint.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: Metaplex metadata PDA for the NO mint.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,
    /// CHECK: collateral SPL mint (devnet mUSDC).
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    pub pm_amm_program: UncheckedAccount<'info>,
    /// CHECK: Metaplex Token Metadata program.
    pub token_metadata_program: UncheckedAccount<'info>,
    /// CHECK: SPL Token program.
    pub token_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// CHECK: rent sysvar.
    pub rent: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct SpikeResolve<'info> {
    /// CHECK: Verdict authority PDA, signer of the pm-AMM CPI.
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market; the CPI rejects it unless authority == our PDA.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[error_code]
pub enum VerdictError {
    #[msg("end_ts must be more than 300 seconds in the future")]
    MarketTooShort,
    #[msg("Market name must be 1..=64 bytes")]
    InvalidName,
    #[msg("Authority account is not the Verdict authority PDA")]
    InvalidAuthority,
    #[msg("Market account does not match the pm-AMM market PDA")]
    InvalidMarket,
    #[msg("YES mint does not match the pm-AMM PDA")]
    InvalidYesMint,
    #[msg("NO mint does not match the pm-AMM PDA")]
    InvalidNoMint,
    #[msg("Vault does not match the pm-AMM PDA")]
    InvalidVault,
    #[msg("YES metadata does not match the Metaplex PDA")]
    InvalidYesMetadata,
    #[msg("NO metadata does not match the Metaplex PDA")]
    InvalidNoMetadata,
    #[msg("Wrong pm-AMM program id")]
    WrongPmAmmProgram,
    #[msg("Wrong Metaplex metadata program id")]
    WrongMetadataProgram,
    #[msg("Wrong SPL token program id")]
    WrongTokenProgram,
    #[msg("Wrong rent sysvar")]
    WrongRentSysvar,
    #[msg("Winning side must be 0 (YES) or 1 (NO)")]
    InvalidOutcome,
}
