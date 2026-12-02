/**
 * End-to-end UI dispute test over Chrome DevTools Protocol.
 *
 * Prerequisites:
 *   - the web app is running on :3100
 *   - chrome-headless is running with --remote-debugging-port=9222
 *   - a market is Attested and its dispute window is open
 *
 *   source scripts/env.sh
 *   SOLANA_RPC_URL=https://api.devnet.solana.com MARKET=<market> pnpm exec tsx scripts/ui-dispute.ts
 */
import { createRequire } from "node:module";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

const require = createRequire(import.meta.url);

const WEB = process.env.WEB_URL ?? "http://127.0.0.1:3100";
const CDP = process.env.CDP_URL ?? "http://localhost:9222";
const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const MARKET =
  process.env.MARKET ?? "C35SH5Shrj6ddA7u4M1ANNVogfNjb52ffqLd3xuf3w6k";
const VERDICT = new PublicKey(
  "9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ"
);
const USDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";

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

  const faucet = await fetch(FAUCET, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: burner.publicKey.toBase58() }),
  }).then((r) => r.json());
  console.log("faucet", faucet);

  const ata = getAssociatedTokenAddressSync(USDC, burner.publicKey);
  for (let i = 0; i < 20; i++) {
    const sol = await connection.getBalance(burner.publicKey);
    const usdc = await connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0);
    if (sol > 0.02 * 1e9 && usdc >= 1) break;
    await sleep(1500);
  }

  const targets = (await fetch(`${CDP}/json/list`).then((r) => r.json())) as Array<{
    type: string;
    webSocketDebuggerUrl: string;
  }>;
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("no CDP page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((res, rej) => {
    ws.onopen = () => res();
    ws.onerror = (e) => rej(e);
  });

  let id = 0;
  const pending = new Map<number, (value: any) => void>();
  ws.onmessage = (event) => {
    const data = JSON.parse(String((event as MessageEvent).data));
    if (data.id && pending.has(data.id)) {
      pending.get(data.id)!(data);
      pending.delete(data.id);
    }
  };
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, (data) =>
        data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result)
      );
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: `${WEB}/market/${MARKET}` });
  await sleep(6000);

  const secret = JSON.stringify(Array.from(burner.secretKey));
  await send("Runtime.evaluate", {
    expression: `localStorage.setItem("verdict:burner", ${JSON.stringify(
      secret
    )}); localStorage.setItem("verdict:autofund:${burner.publicKey.toBase58()}", "1"); "ok"`,
    returnByValue: true,
  });
  await send("Page.reload");
  await sleep(16000);

  const before = await send("Runtime.evaluate", {
    expression: "document.body.innerText",
    returnByValue: true,
  });
  console.log("--- page before ---");
  console.log(String(before.result.value).slice(0, 1200));

  const buttons = await send("Runtime.evaluate", {
    expression: `[...document.querySelectorAll("button")].map((b) => b.textContent).join(" | ")`,
    returnByValue: true,
  });
  console.log("buttons:", buttons.result.value);

  const click = await send("Runtime.evaluate", {
    expression: `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent && x.textContent.includes("Dispute")); if (!b) return "not-found"; b.click(); return "clicked"; })()`,
    returnByValue: true,
  });
  console.log("click:", click.result.value);
  if (click.result.value !== "clicked") throw new Error("dispute button not found");

  await sleep(25000);
  const after = await send("Runtime.evaluate", {
    expression: "document.body.innerText",
    returnByValue: true,
  });
  console.log("--- page after ---");
  console.log(String(after.result.value).slice(0, 1600));

  const [specPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("spec"), new PublicKey(MARKET).toBuffer()],
    VERDICT
  );
  const info = await connection.getAccountInfo(specPda);
  console.log(`spec ${specPda.toBase58()} state=${info?.data[88]} (2=Disputed)`);
  if (info?.data[88] !== 2) throw new Error("on-chain state is not Disputed");

  const finalize = await send("Runtime.evaluate", {
    expression: `[...document.querySelectorAll("button")].some((b) => b.textContent && b.textContent.includes("Finalize"))`,
    returnByValue: true,
  });
  console.log("finalize button present:", finalize.result.value);
  console.log("\nUI DISPUTE OK");
  ws.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
