/**
 * Final production check in a fresh Chrome profile (incognito-equivalent):
 * home → burner auto-fund → create a market → buy YES.
 *
 *   chrome-headless --remote-debugging-port=9222 --remote-allow-origins=* about:blank
 *   pnpm exec tsx scripts/ui-final-check.ts
 */
import { writeFileSync } from "node:fs";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

const WEB = "https://solana-verdict.vercel.app";
const CDP = process.env.CDP_URL ?? "http://localhost:9222";
const RPC = "https://api.devnet.solana.com";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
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
  const evaluate = async (expression: string) => {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return r.result?.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");

  console.log("== home ==");
  await send("Page.navigate", { url: WEB });
  await sleep(18000);
  const home = String(await evaluate("document.body.innerText"));
  console.log(home.slice(0, 700));

  const secret = await evaluate(`localStorage.getItem("verdict:burner")`);
  let burner: Keypair | null = null;
  if (secret) {
    burner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
    const balance = await new Connection(RPC, "confirmed").getBalance(burner.publicKey);
    console.log(`burner ${burner.publicKey.toBase58()} ${balance / 1e9} SOL`);
  } else {
    console.log("burner: NOT FOUND");
  }

  if (!home.includes("1000 mUSDC")) {
    const funded = await evaluate(
      `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').trim()==='Fund'); if(!b) return 'no-fund'; if(b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`
    );
    console.log("fund click:", funded);
    for (let i = 0; i < 20; i++) {
      const txt = String(await evaluate("document.body.innerText"));
      if (txt.includes("1000 mUSDC")) { console.log("mUSDC funded"); break; }
      await sleep(1500);
    }
  }

  console.log("\n== create page ==");
  await send("Page.navigate", { url: `${WEB}/create` });
  await sleep(7000);
  let createText = String(await evaluate("document.body.innerText"));
  console.log(createText.slice(0, 600));

  if (createText.includes("not enough mUSDC")) {
    const f = await evaluate(
      `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').trim()==='Fund' || (x.textContent||'').includes('Get mUSDC')); if(!b) return 'no-fund'; if(b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`
    );
    console.log("create-page fund:", f);
    await sleep(10000);
    createText = String(await evaluate("document.body.innerText"));
  }

  // Wait until the burner is ready and the create button is enabled.
  for (let i = 0; i < 15; i++) {
    const state = await evaluate(
      `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').includes('Create market')); return b ? (b.disabled ? 'disabled' : 'ready') : 'missing'; })()`
    );
    if (state === "ready") break;
    await sleep(2000);
  }

  const clicked = await evaluate(
    `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').includes('Create market')); if(!b) return 'not-found'; if(b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`
  );
  console.log("create click:", clicked);

  let url = "";
  for (let i = 0; i < 40; i++) {
    url = String(await evaluate("location.href"));
    if (url.includes("/market/")) break;
    await sleep(2000);
  }
  console.log("market url:", url);
  if (!url.includes("/market/")) {
    console.log("CREATE FAILED — page text:");
    console.log(String(await evaluate("document.body.innerText")).slice(0, 1600));
    ws.close();
    return;
  }
  await sleep(8000);

  const marketText = String(await evaluate("document.body.innerText"));
  console.log(marketText.slice(0, 1000));

  const amount = await evaluate(
    `(() => { const el=[...document.querySelectorAll('input')].find((i)=>i.getAttribute('inputmode')==='decimal') || document.querySelector('input'); if(!el) return 'no-input'; const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el,'5'); el.dispatchEvent(new Event('input',{bubbles:true})); return el.value; })()`
  );
  console.log("trade amount:", amount);
  await sleep(2000);

  let buyState = "";
  for (let i = 0; i < 10; i++) {
    buyState = await evaluate(
      `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').trim()==='Buy YES'); return b ? (b.disabled ? 'disabled' : 'ready') : 'missing'; })()`
    );
    if (buyState === "ready") break;
    await sleep(2000);
  }
  const buy = await evaluate(
    `(() => { const b=[...document.querySelectorAll('button')].find((x)=>(x.textContent||'').trim()==='Buy YES'); if(!b) return 'not-found'; if(b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`
  );
  console.log("buy click:", buy);
  await sleep(25000);

  const after = String(await evaluate("document.body.innerText"));
  console.log(after.slice(0, 1400));

  const txHref = await evaluate(
    `(() => { const a=[...document.querySelectorAll('a')].find((x)=>x.href.includes('solscan.io/tx/')); return a ? a.href : null; })()`
  );
  console.log("trade tx:", txHref);

  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync("/tmp/verdict-final-market.png", Buffer.from(shot.data, "base64"));

  if (url.includes("/market/")) {
    const market = new PublicKey(url.split("/market/")[1].split(/[?#]/)[0]);
    const connection = new Connection(RPC, "confirmed");
    const info = await connection.getAccountInfo(market);
    const sigs = await connection.getSignaturesForAddress(market, { limit: 3 });
    console.log("market account:", market.toBase58(), "exists:", Boolean(info));
    console.log("market sigs:", sigs.map((s) => s.signature).join("\n"));
  }

  ws.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
