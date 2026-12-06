"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  Transaction,
  type TransactionInstruction,
  sendAndConfirmTransaction,
  type PublicKey,
} from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { COLLATERAL_MINT, FAUCET_URL, PM_AMM_PROGRAM_ID, RPC_URL } from "./constants";

const STORAGE_KEY = "verdict:burner";

interface BurnerContextValue {
  keypair: Keypair | null;
  publicKey: PublicKey | null;
  connection: Connection;
  client: any | null;
  sol: number;
  usdc: number;
  busy: boolean;
  status: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  fund: () => Promise<void>;
  send: (ixs: TransactionInstruction[], opts?: { computeUnits?: number }) => Promise<string>;
}

const BurnerContext = createContext<BurnerContextValue | null>(null);

export function BurnerProvider({ children }: { children: ReactNode }) {
  const connection = useMemo(() => new Connection(RPC_URL, "confirmed"), []);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [sol, setSol] = useState(0);
  const [usdc, setUsdc] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        setKeypair(Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))));
        return;
      }
    } catch {
      // fall through to a fresh burner
    }
    const kp = Keypair.generate();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
    setKeypair(kp);
  }, []);

  const client = useMemo(() => {
    if (!keypair) return null;
    const provider = new AnchorProvider(connection, new Wallet(keypair), {
      commitment: "confirmed",
    });
    return PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, COLLATERAL_MINT);
  }, [connection, keypair]);

  const refresh = useCallback(async () => {
    if (!keypair) return;
    const lamports = await connection.getBalance(keypair.publicKey);
    setSol(lamports / LAMPORTS_PER_SOL);
    try {
      const ata = getAssociatedTokenAddressSync(COLLATERAL_MINT, keypair.publicKey);
      const balance = await connection.getTokenAccountBalance(ata);
      setUsdc(balance.value.uiAmount ?? 0);
    } catch {
      setUsdc(0);
    }
  }, [connection, keypair]);

  const fund = useCallback(async () => {
    if (!keypair) return;
    setBusy(true);
    setError(null);
    setStatus("Funding burner…");
    try {
      const address = keypair.publicKey.toBase58();
      await fetch("/api/sponsor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address }),
      }).catch(() => null);
      let statusText = "Faucet unavailable — try again in a minute";
      try {
        const res = await fetch(FAUCET_URL, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ wallet: address }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string; amount?: number };
        if (res.ok) {
          statusText = `Funded with ${json.amount ?? 1000} mUSDC`;
        } else {
          throw new Error(json.error ?? "external faucet failed");
        }
      } catch {
        // The pm-AMM faucet has a daily cap. Fall back to the sponsor's mUSDC.
        try {
          const res = await fetch("/api/faucet", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ wallet: address }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: string; amount?: number; skipped?: boolean };
          statusText = res.ok
            ? json.skipped
              ? "mUSDC already funded"
              : `Funded with ${json.amount ?? 100} mUSDC`
            : json.error ?? "Faucet unavailable — try again in a minute";
        } catch (err) {
          statusText = err instanceof Error ? err.message : "Faucet unavailable";
        }
      }
      setStatus(statusText);
      await new Promise((r) => setTimeout(r, 1500));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [keypair, refresh]);

  useEffect(() => {
    if (!keypair) return;
    const flag = `verdict:autofund:${keypair.publicKey.toBase58()}`;
    void (async () => {
      await refresh();
      if (!localStorage.getItem(flag)) {
        localStorage.setItem(flag, "1");
        await fund();
      }
    })();
  }, [keypair, refresh, fund]);

  useEffect(() => {
    if (!keypair) return;
    const id = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(id);
  }, [keypair, refresh]);

  const send = useCallback(
    async (ixs: TransactionInstruction[], opts?: { computeUnits?: number }) => {
      if (!keypair) throw new Error("burner is not ready yet");
      setBusy(true);
      setError(null);
      try {
        const tx = new Transaction();
        tx.add(
          ComputeBudgetProgram.setComputeUnitLimit({ units: opts?.computeUnits ?? 400_000 })
        );
        tx.add(...ixs);
        const sig = await sendAndConfirmTransaction(connection, tx, [keypair], {
          commitment: "confirmed",
        });
        await refresh();
        return sig;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [connection, keypair, refresh]
  );

  const value = useMemo<BurnerContextValue>(
    () => ({
      keypair,
      publicKey: keypair?.publicKey ?? null,
      connection,
      client,
      sol,
      usdc,
      busy,
      status,
      error,
      refresh,
      fund,
      send,
    }),
    [keypair, connection, client, sol, usdc, busy, status, error, refresh, fund, send]
  );

  return <BurnerContext.Provider value={value}>{children}</BurnerContext.Provider>;
}

export function useBurner(): BurnerContextValue {
  const ctx = useContext(BurnerContext);
  if (!ctx) throw new Error("useBurner must be used inside BurnerProvider");
  return ctx;
}
