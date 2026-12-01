//! Verdict — verifiable resolution for pm-AMM markets.
//!
//! Product program (P1). The pre-hackathon CPI spike lives at the bottom of the
//! `#[program]` block and stays for reproducibility (E0.4).
//!
//! Model:
//!   * `Spec`        — `["spec", market]`: resolution rule, state, resolver.
//!   * `Attestation` — `["att", market]`: reading, outcome, evidence hash.
//!   * `Dispute`     — `["dispute", market]`: reason hash, bond, timestamp.
//!   * `Escrow`      — `["escrow", market]`: resolver bond (and disputer bond).
//!   * `authority`   — `["authority"]`: a **system account** (no data) that is
//!     pm-AMM's `market.authority` and the rent payer for the market. See
//!     ADR-009: it must not be an `Account<Authority>` with data.
//!
//! Invariants:
//!   * only this program can sign for `authority`, hence only it can resolve;
//!   * `finalize` is impossible before `posted_at + dispute_secs`;
//!   * a dispute moves the spec to `Disputed` and blocks `finalize`;
//!   * the resolver bond is returned on a clean finalize.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    system_instruction,
};

declare_id!("9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ");

/// pm-AMM program id (same on devnet and mainnet).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Metaplex Token Metadata program id (canonical).
pub const METAPLEX_PROGRAM_ID: Pubkey = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/// SPL Token program id.
pub const SPL_TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
/// Rent sysvar account id.
pub const RENT_SYSVAR_ID: Pubkey = pubkey!("SysvarRent111111111111111111111111111111111");

/// Anchor discriminators from the pm-AMM IDL (sha256("global:<name>")[0..8]).
const INITIALIZE_MARKET_DISC: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const RESOLVE_MARKET_DISC: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

const AUTHORITY_SEED: &[u8] = b"authority";
const SPEC_SEED: &[u8] = b"spec";
const ATTESTATION_SEED: &[u8] = b"att";
const DISPUTE_SEED: &[u8] = b"dispute";
const ESCROW_SEED: &[u8] = b"escrow";

const MARKET_SEED: &[u8] = b"market";
const YES_MINT_SEED: &[u8] = b"yes_mint";
const NO_MINT_SEED: &[u8] = b"no_mint";
const VAULT_SEED: &[u8] = b"vault";
const METADATA_SEED: &[u8] = b"metadata";

/// Lamports topped up on the authority PDA before a pm-AMM create. The CPI
/// spends ~0.04 SOL on rent; the remainder is refunded to the payer right away.
const AUTHORITY_TARGET_LAMPORTS: u64 = 60_000_000; // 0.06 SOL

const MIN_MARKET_SECS: i64 = 300;
const MIN_DISPUTE_SECS: i64 = 60;
const MAX_DISPUTE_SECS: i64 = 7 * 24 * 60 * 60;

#[program]
pub mod verdict {
    use super::*;

    /// Create a pm-AMM market with `authority = Verdict PDA`, and store the
    /// resolution spec on-chain.
    #[allow(clippy::too_many_arguments)]
    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        spec_hash: [u8; 32],
        name: String,
        end_ts: i64,
        initial_price_bps: u16,
        resolve_at: i64,
        dispute_secs: i64,
        resolver_bond: u64,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(end_ts > now + MIN_MARKET_SECS, VerdictError::MarketTooShort);
        require!(resolve_at >= end_ts, VerdictError::ResolveBeforeEnd);
        require!(
            (MIN_DISPUTE_SECS..=MAX_DISPUTE_SECS).contains(&dispute_secs),
            VerdictError::InvalidDisputeWindow
        );
        require!(
            !name.is_empty() && name.len() <= 64,
            VerdictError::InvalidName
        );
        require!(spec_hash != [0u8; 32], VerdictError::InvalidSpecHash);
        require!(resolver_bond > 0, VerdictError::InvalidBond);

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

        // --- check every PDA the CPI touches ------------------------------
        let (authority, authority_bump) =
            Pubkey::find_program_address(&[AUTHORITY_SEED], ctx.program_id);
        require_keys_eq!(
            ctx.accounts.authority.key(),
            authority,
            VerdictError::InvalidAuthority
        );

        let (market, _) =
            Pubkey::find_program_address(&[MARKET_SEED, &market_id.to_le_bytes()], &pm_amm);
        require_keys_eq!(ctx.accounts.market.key(), market, VerdictError::InvalidMarket);

        let (yes_mint, _) =
            Pubkey::find_program_address(&[YES_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(ctx.accounts.yes_mint.key(), yes_mint, VerdictError::InvalidYesMint);

        let (no_mint, _) =
            Pubkey::find_program_address(&[NO_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(ctx.accounts.no_mint.key(), no_mint, VerdictError::InvalidNoMint);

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

        // --- fund the PDA (pm-AMM's rent payer), then CPI -----------------
        let current = ctx.accounts.authority.to_account_info().lamports();
        if current < AUTHORITY_TARGET_LAMPORTS {
            let ix = system_instruction::transfer(
                &ctx.accounts.payer.key(),
                &authority,
                AUTHORITY_TARGET_LAMPORTS - current,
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

        let mut data = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
        data.extend_from_slice(&INITIALIZE_MARKET_DISC);
        data.extend_from_slice(&market_id.to_le_bytes());
        data.extend_from_slice(&end_ts.to_le_bytes());
        data.extend_from_slice(&(name.len() as u32).to_le_bytes());
        data.extend_from_slice(name.as_bytes());
        data.extend_from_slice(&initial_price_bps.to_le_bytes());

        let ix = Instruction {
            program_id: pm_amm,
            accounts: vec![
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
                AccountMeta::new_readonly(RENT_SYSVAR_ID, false),
            ],
            data,
        };
        invoke_signed(
            &ix,
            &[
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
            ],
            &[&[AUTHORITY_SEED, &[authority_bump]]],
        )?;

        // Return whatever the CPI did not spend. The PDA stays a system
        // account with zero lamports, which is fine (ADR-009).
        let remaining = ctx.accounts.authority.to_account_info().lamports();
        if remaining > 0 {
            let refund = system_instruction::transfer(&authority, &ctx.accounts.payer.key(), remaining);
            invoke_signed(
                &refund,
                &[
                    ctx.accounts.authority.to_account_info(),
                    ctx.accounts.payer.to_account_info(),
                    ctx.accounts.system_program.to_account_info(),
                ],
                &[&[AUTHORITY_SEED, &[authority_bump]]],
            )?;
        }

        let spec = &mut ctx.accounts.spec;
        spec.market = market;
        spec.spec_hash = spec_hash;
        spec.resolve_at = resolve_at;
        spec.dispute_secs = dispute_secs;
        spec.state = MarketState::Open;
        spec.resolver = ctx.accounts.payer.key();
        spec.resolver_bond = resolver_bond;
        spec.bump = ctx.bumps.spec;

        emit!(MarketCreated {
            market,
            spec: spec.key(),
            authority,
            spec_hash,
            resolve_at,
        });
        Ok(())
    }

    /// Publish a reading for a market whose `resolve_at` has passed.
    pub fn post_attestation(
        ctx: Context<PostAttestation>,
        reading: i64,
        outcome: u8,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let spec = &mut ctx.accounts.spec;

        require!(spec.state == MarketState::Open, VerdictError::InvalidState);
        require!(now >= spec.resolve_at, VerdictError::BeforeResolveAt);
        require_keys_eq!(
            ctx.accounts.resolver.key(),
            spec.resolver,
            VerdictError::Unauthorized
        );
        require!(outcome <= 1, VerdictError::InvalidOutcome);
        require_keys_eq!(
            spec.market,
            ctx.accounts.market.key(),
            VerdictError::InvalidMarket
        );

        if spec.resolver_bond > 0 {
            let ix = system_instruction::transfer(
                &ctx.accounts.resolver.key(),
                &ctx.accounts.escrow.key(),
                spec.resolver_bond,
            );
            invoke(
                &ix,
                &[
                    ctx.accounts.resolver.to_account_info(),
                    ctx.accounts.escrow.to_account_info(),
                    ctx.accounts.system_program.to_account_info(),
                ],
            )?;
        }

        let attestation = &mut ctx.accounts.attestation;
        attestation.market = spec.market;
        attestation.reading = reading;
        attestation.outcome = outcome;
        attestation.evidence_hash = evidence_hash;
        attestation.posted_at = now;
        attestation.signer = ctx.accounts.resolver.key();
        attestation.bump = ctx.bumps.attestation;

        spec.state = MarketState::Attested;

        emit!(Attested {
            market: spec.market,
            reading,
            outcome,
            evidence_hash,
            posted_at: now,
        });
        Ok(())
    }

    /// Raise a dispute inside the window. Blocks `finalize` until arbitration.
    pub fn dispute(ctx: Context<RaiseDispute>, reason_hash: [u8; 32]) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let spec = &mut ctx.accounts.spec;
        let attestation = &ctx.accounts.attestation;

        require!(spec.state == MarketState::Attested, VerdictError::InvalidState);
        require!(
            now < attestation.posted_at + spec.dispute_secs,
            VerdictError::DisputeWindowClosed
        );
        require_keys_eq!(
            spec.market,
            ctx.accounts.market.key(),
            VerdictError::InvalidMarket
        );

        let bond = spec
            .resolver_bond
            .checked_mul(2)
            .ok_or(VerdictError::MathOverflow)?;

        let ix = system_instruction::transfer(
            &ctx.accounts.disputer.key(),
            &ctx.accounts.escrow.key(),
            bond,
        );
        invoke(
            &ix,
            &[
                ctx.accounts.disputer.to_account_info(),
                ctx.accounts.escrow.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
        )?;

        let dispute = &mut ctx.accounts.dispute;
        dispute.market = spec.market;
        dispute.reason_hash = reason_hash;
        dispute.created_at = now;
        dispute.bond = bond;
        dispute.bump = ctx.bumps.dispute;

        spec.state = MarketState::Disputed;

        emit!(Disputed {
            market: spec.market,
            reason_hash,
            bond,
            created_at: now,
        });
        Ok(())
    }

    /// Resolve the pm-AMM market. Only possible for an undisputed attestation
    /// whose dispute window has closed.
    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let spec = &mut ctx.accounts.spec;
        let attestation = &ctx.accounts.attestation;

        require!(spec.state == MarketState::Attested, VerdictError::InvalidState);
        require!(
            now >= attestation.posted_at + spec.dispute_secs,
            VerdictError::DisputeWindowOpen
        );
        require_keys_eq!(
            spec.market,
            ctx.accounts.market.key(),
            VerdictError::InvalidMarket
        );
        require_keys_eq!(
            ctx.accounts.resolver.key(),
            spec.resolver,
            VerdictError::Unauthorized
        );

        let authority_bump = ctx.bumps.authority;
        let mut data = Vec::with_capacity(9);
        data.extend_from_slice(&RESOLVE_MARKET_DISC);
        data.push(attestation.outcome);

        let ix = Instruction {
            program_id: ctx.accounts.pm_amm_program.key(),
            accounts: vec![
                AccountMeta::new_readonly(ctx.accounts.authority.key(), true),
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

        spec.state = MarketState::Finalized;

        if spec.resolver_bond > 0 {
            let escrow_bump = ctx.bumps.escrow;
            let market_key = spec.market;
            let ix = system_instruction::transfer(
                &ctx.accounts.escrow.key(),
                &ctx.accounts.resolver.key(),
                spec.resolver_bond,
            );
            invoke_signed(
                &ix,
                &[
                    ctx.accounts.escrow.to_account_info(),
                    ctx.accounts.resolver.to_account_info(),
                    ctx.accounts.system_program.to_account_info(),
                ],
                &[&[ESCROW_SEED, market_key.as_ref(), &[escrow_bump]]],
            )?;
        }

        emit!(Finalized {
            market: spec.market,
            outcome: attestation.outcome,
        });
        Ok(())
    }

    // ------------------------------------------------------------------
    // E0.4 CPI spike — kept for reproducibility (see docs/cpi-accounts.md).
    // ------------------------------------------------------------------

    /// Create a pm-AMM market with `authority = Verdict PDA` (no Spec).
    pub fn spike_create(
        ctx: Context<SpikeCreate>,
        market_id: u64,
        end_ts: i64,
        name: String,
        initial_price_bps: u16,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(end_ts > now + MIN_MARKET_SECS, VerdictError::MarketTooShort);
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
        require_keys_eq!(ctx.accounts.rent.key(), RENT_SYSVAR_ID, VerdictError::WrongRentSysvar);

        let (authority, authority_bump) =
            Pubkey::find_program_address(&[AUTHORITY_SEED], ctx.program_id);
        require_keys_eq!(
            ctx.accounts.authority.key(),
            authority,
            VerdictError::InvalidAuthority
        );

        let (market, _) =
            Pubkey::find_program_address(&[MARKET_SEED, &market_id.to_le_bytes()], &pm_amm);
        require_keys_eq!(ctx.accounts.market.key(), market, VerdictError::InvalidMarket);

        let (yes_mint, _) =
            Pubkey::find_program_address(&[YES_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(ctx.accounts.yes_mint.key(), yes_mint, VerdictError::InvalidYesMint);

        let (no_mint, _) =
            Pubkey::find_program_address(&[NO_MINT_SEED, market.as_ref()], &pm_amm);
        require_keys_eq!(ctx.accounts.no_mint.key(), no_mint, VerdictError::InvalidNoMint);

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

        let current = ctx.accounts.authority.to_account_info().lamports();
        if current < AUTHORITY_TARGET_LAMPORTS {
            let top_up = AUTHORITY_TARGET_LAMPORTS - current;
            let ix = system_instruction::transfer(&ctx.accounts.payer.key(), &authority, top_up);
            invoke(
                &ix,
                &[
                    ctx.accounts.payer.to_account_info(),
                    ctx.accounts.authority.to_account_info(),
                    ctx.accounts.system_program.to_account_info(),
                ],
            )?;
        }

        let mut data = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
        data.extend_from_slice(&INITIALIZE_MARKET_DISC);
        data.extend_from_slice(&market_id.to_le_bytes());
        data.extend_from_slice(&end_ts.to_le_bytes());
        data.extend_from_slice(&(name.len() as u32).to_le_bytes());
        data.extend_from_slice(name.as_bytes());
        data.extend_from_slice(&initial_price_bps.to_le_bytes());

        let ix = Instruction {
            program_id: pm_amm,
            accounts: vec![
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
                AccountMeta::new_readonly(RENT_SYSVAR_ID, false),
            ],
            data,
        };
        invoke_signed(
            &ix,
            &[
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
            ],
            &[&[AUTHORITY_SEED, &[authority_bump]]],
        )?;

        msg!("Verdict: spike market {} created by PDA {}", market_id, authority);
        Ok(())
    }

    /// Resolve a spike market from the PDA (E0.4 evidence).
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
            "Verdict: spike market {} resolved as {} by PDA {}",
            ctx.accounts.market.key(),
            winning_side,
            authority
        );
        Ok(())
    }
}

// ============================================================================
// Accounts
// ============================================================================

#[derive(Accounts)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: Verdict authority PDA — system account, pm-AMM's rent payer.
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
    #[account(
        init,
        payer = payer,
        space = Spec::LEN,
        seeds = [SPEC_SEED, market.key().as_ref()],
        bump
    )]
    pub spec: Account<'info, Spec>,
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
pub struct PostAttestation<'info> {
    /// CHECK: pm-AMM market, referenced by the spec.
    pub market: UncheckedAccount<'info>,
    #[account(mut, seeds = [SPEC_SEED, market.key().as_ref()], bump = spec.bump)]
    pub spec: Account<'info, Spec>,
    #[account(
        init,
        payer = resolver,
        space = Attestation::LEN,
        seeds = [ATTESTATION_SEED, market.key().as_ref()],
        bump
    )]
    pub attestation: Account<'info, Attestation>,
    #[account(mut)]
    pub resolver: Signer<'info>,
    /// CHECK: escrow PDA, a system account that holds bonds.
    #[account(mut, seeds = [ESCROW_SEED, market.key().as_ref()], bump)]
    pub escrow: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RaiseDispute<'info> {
    /// CHECK: pm-AMM market, referenced by the spec.
    pub market: UncheckedAccount<'info>,
    #[account(mut, seeds = [SPEC_SEED, market.key().as_ref()], bump = spec.bump)]
    pub spec: Account<'info, Spec>,
    #[account(seeds = [ATTESTATION_SEED, market.key().as_ref()], bump = attestation.bump)]
    pub attestation: Account<'info, Attestation>,
    #[account(
        init,
        payer = disputer,
        space = Dispute::LEN,
        seeds = [DISPUTE_SEED, market.key().as_ref()],
        bump
    )]
    pub dispute: Account<'info, Dispute>,
    #[account(mut)]
    pub disputer: Signer<'info>,
    /// CHECK: escrow PDA, a system account that holds bonds.
    #[account(mut, seeds = [ESCROW_SEED, market.key().as_ref()], bump)]
    pub escrow: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    /// CHECK: Verdict authority PDA, signer of the pm-AMM CPI.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market to resolve.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    #[account(mut, seeds = [SPEC_SEED, market.key().as_ref()], bump = spec.bump)]
    pub spec: Account<'info, Spec>,
    #[account(seeds = [ATTESTATION_SEED, market.key().as_ref()], bump = attestation.bump)]
    pub attestation: Account<'info, Attestation>,
    /// CHECK: escrow PDA, a system account that holds bonds.
    #[account(mut, seeds = [ESCROW_SEED, market.key().as_ref()], bump)]
    pub escrow: UncheckedAccount<'info>,
    #[account(mut)]
    pub resolver: SystemAccount<'info>,
    /// CHECK: pm-AMM program.
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SpikeCreate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: Verdict authority PDA — system account, pm-AMM's rent payer.
    #[account(mut)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market PDA, created by the CPI.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: pm-AMM YES mint PDA.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM NO mint PDA.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM vault PDA.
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
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market; the CPI rejects it unless authority == our PDA.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    pub pm_amm_program: UncheckedAccount<'info>,
}

// ============================================================================
// State
// ============================================================================

#[account]
pub struct Spec {
    pub market: Pubkey,
    pub spec_hash: [u8; 32],
    pub resolve_at: i64,
    pub dispute_secs: i64,
    pub state: MarketState,
    pub resolver: Pubkey,
    pub resolver_bond: u64,
    pub bump: u8,
}

impl Spec {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 8 + 1 + 32 + 8 + 1;
}

#[account]
pub struct Attestation {
    pub market: Pubkey,
    pub reading: i64,
    pub outcome: u8,
    pub evidence_hash: [u8; 32],
    pub posted_at: i64,
    pub signer: Pubkey,
    pub bump: u8,
}

impl Attestation {
    pub const LEN: usize = 8 + 32 + 8 + 1 + 32 + 8 + 32 + 1;
}

#[account]
pub struct Dispute {
    pub market: Pubkey,
    pub reason_hash: [u8; 32],
    pub created_at: i64,
    pub bond: u64,
    pub bump: u8,
}

impl Dispute {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 8 + 1;
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MarketState {
    Open,
    Attested,
    Disputed,
    Finalized,
    Void,
}

// ============================================================================
// Events
// ============================================================================

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub spec: Pubkey,
    pub authority: Pubkey,
    pub spec_hash: [u8; 32],
    pub resolve_at: i64,
}

#[event]
pub struct Attested {
    pub market: Pubkey,
    pub reading: i64,
    pub outcome: u8,
    pub evidence_hash: [u8; 32],
    pub posted_at: i64,
}

#[event]
pub struct Disputed {
    pub market: Pubkey,
    pub reason_hash: [u8; 32],
    pub bond: u64,
    pub created_at: i64,
}

#[event]
pub struct Finalized {
    pub market: Pubkey,
    pub outcome: u8,
}

// ============================================================================
// Errors
// ============================================================================

#[error_code]
pub enum VerdictError {
    #[msg("end_ts must be more than 300 seconds in the future")]
    MarketTooShort,
    #[msg("resolve_at must be >= end_ts")]
    ResolveBeforeEnd,
    #[msg("Dispute window must be between 60 and 604800 seconds")]
    InvalidDisputeWindow,
    #[msg("Market name must be 1..=64 bytes")]
    InvalidName,
    #[msg("spec_hash must not be all zeroes")]
    InvalidSpecHash,
    #[msg("Resolver bond must be positive")]
    InvalidBond,
    #[msg("Invalid market state for this action")]
    InvalidState,
    #[msg("Cannot attest before resolve_at")]
    BeforeResolveAt,
    #[msg("Only the designated resolver may attest or finalize")]
    Unauthorized,
    #[msg("Outcome must be 0 (YES) or 1 (NO)")]
    InvalidOutcome,
    #[msg("Dispute window has already closed")]
    DisputeWindowClosed,
    #[msg("Dispute window is still open")]
    DisputeWindowOpen,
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
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
