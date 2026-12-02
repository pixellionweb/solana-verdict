# Local, self-contained Solana/Anchor toolchain for this workspace.
#
# The DSH file sandbox only allows writes inside the repository, so the
# toolchain lives in .toolchain/ (gitignored) instead of $HOME. Source this
# file before any solana/anchor/cargo-build-sbf command:
#
#   source scripts/env.sh
#
# It keeps the real $HOME for rustup/git and redirects only the directories
# that the Solana toolchain writes to.

VERDICT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
VERDICT_TOOLCHAIN="$VERDICT_ROOT/.toolchain"

export VERDICT_ROOT
export VERDICT_TOOLCHAIN
export REAL_HOME="${REAL_HOME:-$HOME}"

# rustup writes the SBF toolchain symlink into $RUSTUP_HOME/toolchains, so it
# must be writable from the sandbox: keep a local RUSTUP_HOME and link the real
# toolchains into it (see .toolchain/rustup/settings.toml).
export RUSTUP_HOME="${RUSTUP_HOME:-$VERDICT_TOOLCHAIN/rustup}"

# Solana CLI config + keypair + Anchor downloads all land under .toolchain/home.
export HOME="$VERDICT_TOOLCHAIN/home"
export CARGO_HOME="$VERDICT_TOOLCHAIN/cargo"

export PATH="$VERDICT_TOOLCHAIN/bin:$VERDICT_TOOLCHAIN/cargo/bin:$VERDICT_TOOLCHAIN/solana/active_release/bin:$PATH"

# Anchor convenience: scripts and `anchor` pick these up without Anchor.toml edits.
export ANCHOR_PROVIDER_URL="${ANCHOR_PROVIDER_URL:-https://api.devnet.solana.com}"
export ANCHOR_WALLET="${ANCHOR_WALLET:-$HOME/.config/solana/id.json}"

# Local overrides: SOLANA_RPC_URL, PYTH_API_KEY, ... (never committed).
if [ -f "$VERDICT_ROOT/.env.local" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$VERDICT_ROOT/.env.local"
  set +a
fi
