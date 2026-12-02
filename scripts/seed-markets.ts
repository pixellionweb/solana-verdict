/**
 * E4.2 seed: create three Verdict markets on devnet with liquidity and publish
 * their specs to `specs/` and to the web app's static registry.
 *
 *   source scripts/env.sh
 *   SOLANA_RPC_URL=https://api.devnet.solana.com pnpm exec tsx scripts/seed-markets.ts
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { hashSpec, parseSpec } from "../packages/core/src/spec.js";
import { COLLATERAL_MINT } from "../apps/web/lib/constants.js";
import {
  authorityPda,
  createMarketIx,
  depositLiquidityIx,
  lpPositionPda,
  marketPda,
  metadataPda,
  noMintPda,
  pdaAta,
  specPda,
  vaultPda,
  yesMintPda,
} from "../apps/web/lib/verdict.js";

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const BINANCE =
  "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT";
const COINGECKO =
  "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";

const now = Math.floor(Date.now() / 1000);

const SEEDS = [
  {
    slug: "funding-sol-dec5",
    question: "Will SOL-PERP funding be at least 0.01% on 5 Dec 2026?",
    endTs: Math.floor(Date.parse("2026-12-05T12:00:00Z") / 1000),
    disputeSecs: 3600,
    source: { kind: "funding", url: BINANCE, pick: "lastFundingRate", scale: 100 },
    rule: { op: "gte", threshold: 0.01 },
  },
  {
    slug: "sol-150-dec6",
    question: "Will SOL be at least $150 on 6 Dec 2026?",
    endTs: Math.floor(Date.parse("2026-12-06T12:00:00Z") / 1000),
    disputeSecs: 3600,
    source: { kind: "http-json", url: COINGECKO, pick: "solana.usd", scale: 1 },
    rule: { op: "gte", threshold: 150 },
  },
  {
    slug: "demo-funding-15m",
    question: "Will SOL-PERP funding be at least 0.01% at expiry?",
    endTs: now + 15 * 60,
    disputeSecs: 120,
    source: { kind: "funding", url: BINANCE, pick: "lastFundingRate", scale: 100 },
    rule: { op: "gte", threshold: 0.01 },
  },
];

async function main() {
  const wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC, "confirmed");
  const burnerAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, wallet.publicKey);
  const usdc = Number(
    (await connection.getTokenAccountBalance(burnerAta).catch(() => null))?.value
      .uiAmount ?? 0
  );
  console.log(`RPC ${RPC}`);
  console.log(`wallet ${wallet.publicKey.toBase58()} · ${usdc} mUSDC`);

  const index: Record<string, string> = (() => {
    try {
      return JSON.parse(
        readFileSync(resolve("apps/web/public/specs/index.json"), "utf8")
      );
    } catch {
      return {};
    }
  })();

  for (let i = 0; i < SEEDS.length; i++) {
    const seed = SEEDS[i];
    if (seed.endTs <= now + 300) {
      console.log(`skip ${seed.slug}: deadline is too close`);
      continue;
    }
    const marketId = BigInt(Date.now()) + BigInt(i);
    const market = marketPda(marketId);
    const specKey = specPda(market);
    const name = seed.question.slice(0, 64);
    const spec = parseSpec({
      v: 1,
      market: market.toBase58(),
      question: seed.question,
      source: { ...seed.source, at: new Date(seed.endTs * 1000).toISOString() },
      rule: seed.rule,
      disputeSecs: seed.disputeSecs,
    });
    const specHashHex = hashSpec(spec);
    const bond = 5_000_000n; // 0.005 SOL

    console.log(`\n[${seed.slug}] market ${market.toBase58()}`);
    console.log(`  spec ${specHashHex}`);

    const createIx = createMarketIx({
      payer: wallet.publicKey,
      marketId,
      specHash: Buffer.from(specHashHex, "hex"),
      name,
      endTs: BigInt(seed.endTs),
      initialPriceBps: 5000,
      resolveAt: BigInt(seed.endTs),
      disputeSecs: BigInt(seed.disputeSecs),
      resolverBond: bond,
      market,
      yesMint: yesMintPda(market),
      noMint: noMintPda(market),
      vault: vaultPda(market),
      yesMetadata: metadataPda(yesMintPda(market)),
      noMetadata: metadataPda(noMintPda(market)),
      spec: specKey,
    });
    const createSig = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }),
        createIx
      ),
      [wallet],
      { commitment: "confirmed" }
    );
    console.log(`  create ${createSig}`);

    const liquidity = 50_000_000n; // 50 mUSDC
    if (usdc < 50) {
      console.log("  WARN: not enough mUSDC for liquidity; skipping deposit");
    } else {
      const ataCreate = createAssociatedTokenAccountIdempotentInstruction(
        wallet.publicKey,
        pdaAta(),
        authorityPda(),
        COLLATERAL_MINT
      );
      const transfer = createTransferInstruction(
        burnerAta,
        pdaAta(),
        wallet.publicKey,
        Number(liquidity)
      );
      const deposit = depositLiquidityIx({
        payer: wallet.publicKey,
        market,
        spec: specKey,
        vault: vaultPda(market),
        userCollateral: pdaAta(),
        lpPosition: lpPositionPda(market),
        amount: liquidity,
      });
      const depositSig = await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          ComputeBudgetProgram.setComputeUnitLimit({ units: 900_000 }),
          ataCreate,
          transfer,
          deposit
        ),
        [wallet],
        { commitment: "confirmed" }
      );
      console.log(`  deposit ${depositSig}`);
    }

    mkdirSync(resolve("specs"), { recursive: true });
    mkdirSync(resolve("apps/web/public/specs"), { recursive: true });
    const file = `seed-${seed.slug}.json`;
    const json = JSON.stringify(spec, null, 2) + "\n";
    writeFileSync(resolve("specs", file), json);
    writeFileSync(resolve("apps/web/public/specs", file), json);
    index[specHashHex] = file;
  }

  writeFileSync(
    resolve("apps/web/public/specs/index.json"),
    JSON.stringify(index, null, 2) + "\n"
  );
  console.log("\nregistry written to apps/web/public/specs/index.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
