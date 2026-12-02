/**
 * Create a short-lived devnet market for the UI dispute demo.
 * Resolver = the CLI wallet (the keeper), dispute window = 10 minutes.
 *
 *   source scripts/env.sh
 *   SOLANA_RPC_URL=https://api.devnet.solana.com pnpm exec tsx scripts/dispute-demo.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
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

async function main() {
  const wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC, "confirmed");
  const now = Math.floor(Date.now() / 1000);
  const endTs = now + 360;
  const disputeSecs = 600;
  const marketId = BigInt(Date.now());
  const market = marketPda(marketId);
  const specKey = specPda(market);
  const question = "Will SOL-PERP funding be at least 0.01% (dispute demo)?";
  const spec = parseSpec({
    v: 1,
    market: market.toBase58(),
    question,
    source: {
      kind: "funding",
      url: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT",
      pick: "lastFundingRate",
      scale: 100,
      at: new Date(endTs * 1000).toISOString(),
    },
    rule: { op: "gte", threshold: 0.01 },
    disputeSecs,
  });
  const specHashHex = hashSpec(spec);

  const createIx = createMarketIx({
    payer: wallet.publicKey,
    marketId,
    specHash: Buffer.from(specHashHex, "hex"),
    name: question.slice(0, 64),
    endTs: BigInt(endTs),
    initialPriceBps: 5000,
    resolveAt: BigInt(endTs),
    disputeSecs: BigInt(disputeSecs),
    resolverBond: 5_000_000n,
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
    new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), createIx),
    [wallet],
    { commitment: "confirmed" }
  );

  const walletAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, wallet.publicKey);
  const liquidity = 20_000_000n;
  const depositSig = await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 900_000 }),
      createAssociatedTokenAccountIdempotentInstruction(
        wallet.publicKey,
        pdaAta(),
        authorityPda(),
        COLLATERAL_MINT
      ),
      createTransferInstruction(walletAta, pdaAta(), wallet.publicKey, Number(liquidity)),
      depositLiquidityIx({
        payer: wallet.publicKey,
        market,
        spec: specKey,
        vault: vaultPda(market),
        userCollateral: pdaAta(),
        lpPosition: lpPositionPda(market),
        amount: liquidity,
      })
    ),
    [wallet],
    { commitment: "confirmed" }
  );

  const file = `dispute-demo.json`;
  const json = JSON.stringify(spec, null, 2) + "\n";
  writeFileSync(resolve("specs", file), json);
  writeFileSync(resolve("apps/web/public/specs", file), json);
  const indexPath = resolve("apps/web/public/specs/index.json");
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  index[specHashHex] = file;
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");

  console.log(`RPC           ${RPC}`);
  console.log(`market        ${market.toBase58()}`);
  console.log(`spec          ${specKey.toBase58()}`);
  console.log(`spec hash     ${specHashHex}`);
  console.log(`end_ts        ${endTs} (${new Date(endTs * 1000).toISOString()})`);
  console.log(`dispute secs  ${disputeSecs}`);
  console.log(`create tx     ${createSig}`);
  console.log(`deposit tx    ${depositSig}`);
  console.log(`\nOpen: http://127.0.0.1:3100/market/${market.toBase58()}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
