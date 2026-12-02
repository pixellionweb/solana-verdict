import { PublicKey } from "@solana/web3.js";

export const RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export const VERDICT_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_VERDICT_PROGRAM_ID ?? "9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ"
);
export const PM_AMM_PROGRAM_ID = new PublicKey(
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
export const COLLATERAL_MINT = new PublicKey(
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
export const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);
export const METAPLEX_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
);

export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export const explorerTx = (sig: string) =>
  `https://solscan.io/tx/${sig}?cluster=devnet`;
export const explorerAccount = (address: string) =>
  `https://solscan.io/account/${address}?cluster=devnet`;
