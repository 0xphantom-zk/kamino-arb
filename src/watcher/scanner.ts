import { CONFIG } from "../config/env.js";

export interface ArbOpportunity {
  inputMint: string;
  intermediateMint: string;
  borrowAmountLamports: bigint;
  estimatedGrossProfitLamports: bigint;
  detectedAtMs: number;
}

/**
 * Emits candidate arbitrage opportunities to the builder.
 * Currently yields a baseline WSOL -> USDC -> WSOL check on each tick;
 * swap in a Jupiter quote poller or Yellowstone gRPC pool listener here.
 */
export async function scanForOpportunity(): Promise<ArbOpportunity | null> {
  return {
    inputMint: CONFIG.wsolMint,
    intermediateMint: CONFIG.usdcMint,
    borrowAmountLamports: CONFIG.borrowAmountLamports,
    estimatedGrossProfitLamports: 0n,
    detectedAtMs: Date.now(),
  };
}
