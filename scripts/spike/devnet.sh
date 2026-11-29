#!/usr/bin/env bash
# E0.4 devnet run: wait for SOL, deploy verdict, create a PDA-authority market,
# wait for expiry, resolve it from the PDA, and print explorer evidence.
#
# Usage:
#   scripts/spike/devnet.sh              # waits up to ~1h for >= MIN_LAMPORTS
#   MIN_LAMPORTS=1500000000 scripts/spike/devnet.sh
#
# Requires: source-able scripts/env.sh (the script sources it itself), a built
# program in target/deploy/verdict.so and its keypair in target/deploy/.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
# shellcheck disable=SC1091
source scripts/env.sh

export SOLANA_RPC_URL="${SOLANA_RPC_URL:-https://api.devnet.solana.com}"
export ANCHOR_PROVIDER_URL="$SOLANA_RPC_URL"
MIN_LAMPORTS="${MIN_LAMPORTS:-2000000000}"
PROGRAM_ID="$(solana-keygen pubkey target/deploy/verdict-keypair.json)"
PROOF_FILE="$VERDICT_TOOLCHAIN/devnet-proof.json"

log() { printf '[devnet %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

log "rpc=$SOLANA_RPC_URL wallet=$(solana address) program=$PROGRAM_ID"

# 1. Wait for funds (the user tops up the CLI wallet from a browser wallet).
for _ in $(seq 1 240); do
  BAL="$(solana balance --lamports --url "$SOLANA_RPC_URL" 2>/dev/null | awk '{print $1}' || true)"
  BAL="${BAL:-0}"
  if [ "$BAL" -ge "$MIN_LAMPORTS" ]; then
    log "funded: $BAL lamports"
    break
  fi
  log "balance $BAL < $MIN_LAMPORTS lamports, waiting 15s"
  sleep 15
done
BAL="$(solana balance --lamports --url "$SOLANA_RPC_URL" | awk '{print $1}')"
if [ "$BAL" -lt "$MIN_LAMPORTS" ]; then
  log "ERROR: still underfunded after wait ($BAL lamports)"
  exit 2
fi

# 2. Build if needed and deploy.
if [ ! -f target/deploy/verdict.so ]; then
  log "building program"
  anchor build
fi
log "deploying program"
solana program deploy target/deploy/verdict.so \
  --url "$SOLANA_RPC_URL" \
  --program-id target/deploy/verdict-keypair.json \
  --output json | tee "$VERDICT_TOOLCHAIN/devnet-deploy.json"
solana program show "$PROGRAM_ID" --url "$SOLANA_RPC_URL" | head -10

# 3. Create the market through the Verdict PDA (CPI initialize_market).
log "creating market"
MARKET_TTL_SECS="${MARKET_TTL_SECS:-330}" \
  pnpm exec tsx scripts/spike/create-market.ts | tee "$VERDICT_TOOLCHAIN/devnet-create.log"

# 4. Wait for end_ts and resolve it from the same PDA (CPI resolve_market).
log "waiting for expiry, then resolving"
WAIT=1 WINNING_SIDE="${WINNING_SIDE:-0}" \
  pnpm exec tsx scripts/spike/resolve-market.ts | tee "$VERDICT_TOOLCHAIN/devnet-resolve.log"

# 5. Collect evidence.
python3 - "$PROOF_FILE" "$SOLANA_RPC_URL" <<'PY'
import json, sys, re, pathlib
proof_path, rpc = sys.argv[1], sys.argv[2]
state = json.load(open('.toolchain/spike-market.json'))
create_log = pathlib.Path('.toolchain/devnet-create.log').read_text()
resolve_log = pathlib.Path('.toolchain/devnet-resolve.log').read_text()
def grab(pattern, text):
    m = re.search(pattern, text)
    return m.group(1) if m else None
proof = {
    'cluster': 'devnet',
    'rpc': rpc,
    'program': '9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ',
    'market': state['market'],
    'authority': state['authority'],
    'marketId': state['marketId'],
    'endTs': state['endTs'],
    'createSignature': state['createSignature'],
    'resolveSignature': grab(r'resolve signature\s+(\S+)', resolve_log),
    'authorityCheck': 'market.authority == Verdict PDA' if 'market.authority == Verdict PDA' in create_log else None,
    'resolved': 'resolved           true' in resolve_log,
    'winningSide': grab(r'winning_side\s+(\d+)', resolve_log),
    'explorer': {
        'create': f'https://solscan.io/tx/{state["createSignature"]}?cluster=devnet',
        'resolve': None,
        'market': f'https://solscan.io/account/{state["market"]}?cluster=devnet',
    },
}
if proof['resolveSignature']:
    proof['explorer']['resolve'] = f'https://solscan.io/tx/{proof["resolveSignature"]}?cluster=devnet'
json.dump(proof, open(proof_path, 'w'), indent=2)
print(json.dumps(proof, indent=2))
PY

log "proof written to $PROOF_FILE"
