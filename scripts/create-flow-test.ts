/**
 * Browser-flow simulation for E3.3: a fresh burner gets SOL from the web app's
 * sponsor endpoint, mUSDC from the pm-AMM faucet, then creates a market and
 * deposits liquidity with exactly the builders the UI uses.
 *
 *   SOLANA_RPC_URL=https://api.devnet.solana.com pnpm exec tsx scripts/create-flow-test.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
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

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3100";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const burner = Keypair.generate();
  const connection = new Connection(RPC, "confirmed");
  console.log(`burner ${burner.publicKey.toBase58()}`);

  const sponsor = await fetch(`${WEB}/api/sponsor`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: burner.publicKey.toBase58() }),
  }).then((r) => r.json());
  console.log("sponsor", sponsor);

  const faucet = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: burner.publicKey.toBase58() }),
  }).then((r) => r.json());
  console.log("faucet", faucet);

  for (let i = 0; i < 20; i++) {
    const sol = await connection.getBalance(burner.publicKey);
    const ata = getAssociatedTokenAddressSync(COLLATERAL_MINT, burner.publicKey);
    const usdc = await connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0);
    if (sol > 0.1 * 1e9 && usdc >= 20) {
      console.log(`balances: ${sol / 1e9} SOL, ${usdc} mUSDC`);
      break;
    }
    await sleep(1500);
  }

  const chainNow = Math.floor(Date.now() / 1000);
  const endTs = chainNow + 3600;
  const marketId = BigInt(Date.now());
  const market = marketPda(marketId);
  const specKey = specPda(market);
  const question = "Will SOL-PERP funding be at least 0.01% in an hour?";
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
    disputeSecs: 60,
  });
  const specHashHex = hashSpec(spec);

  const createIx = createMarketIx({
    payer: burner.publicKey,
    marketId,
    specHash: Buffer.from(specHashHex, "hex"),
    name: question.slice(0, 64),
    endTs: BigInt(endTs),
    initialPriceBps: 5000,
    resolveAt: BigInt(endTs),
    disputeSecs: 60n,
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
    [burner],
    { commitment: "confirmed" }
  );
  console.log(`create ${createSig}`);

  const liquidity = 20_000_000n;
  const burnerAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, burner.publicKey);
  const depositSig = await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 900_000 }),
      createAssociatedTokenAccountIdempotentInstruction(
        burner.publicKey,
        pdaAta(),
        authorityPda(),
        COLLATERAL_MINT
      ),
      createTransferInstruction(burnerAta, pdaAta(), burner.publicKey, Number(liquidity)),
      depositLiquidityIx({
        payer: burner.publicKey,
        market,
        spec: specKey,
        vault: vaultPda(market),
        userCollateral: pdaAta(),
        lpPosition: lpPositionPda(market),
        amount: liquidity,
      })
    ),
    [burner],
    { commitment: "confirmed" }
  );
  console.log(`deposit ${depositSig}`);

  const client = PmAmmClient.readOnly(
    connection,
    (await import("../apps/web/lib/constants.js")).PM_AMM_PROGRAM_ID,
    COLLATERAL_MINT
  );
  const m = await client.fetchMarket(market);
  console.log(
    `market ${market.toBase58()} l0=${BigInt(m.lZero.toString()) >> 64n} resYes=${
      BigInt(m.reserveYes.toString()) >> 64n
    } resNo=${BigInt(m.reserveNo.toString()) >> 64n}`
  );

  const file = `flow-${marketId}.json`;
  writeFileSync(resolve("specs", file), JSON.stringify(spec, null, 2) + "\n");
  writeFileSync(resolve("apps/web/public/specs", file), JSON.stringify(spec, null, 2) + "\n");
  const indexPath = resolve("apps/web/public/specs/index.json");
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  index[specHashHex] = file;
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
  console.log(`CREATE FLOW OK · spec ${specHashHex}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
