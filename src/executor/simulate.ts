import {
  getBase64EncodedWireTransaction,
  type Address,
  type FullySignedTransaction,
} from "@solana/kit";
import { rpc } from "../config/env.js";

export interface SimulationOutcome {
  ok: boolean;
  unitsConsumed: bigint;
  wsolDeltaLamports: bigint;
  error?: string;
}

export async function simulateArbTransaction(
  signedTx: FullySignedTransaction,
  userWsolAta: Address,
): Promise<SimulationOutcome> {
  const preBalanceRes = await rpc.getTokenAccountBalance(userWsolAta).send();
  const preLamports = BigInt(preBalanceRes.value.amount);

  const wireTx = getBase64EncodedWireTransaction(signedTx);
  const simRes = await rpc
    .simulateTransaction(wireTx, {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
      accounts: {
        encoding: "base64",
        addresses: [userWsolAta],
      },
    })
    .send();

  if (simRes.value.err) {
    return {
      ok: false,
      unitsConsumed: simRes.value.unitsConsumed ?? 0n,
      wsolDeltaLamports: 0n,
      error: JSON.stringify(simRes.value.err),
    };
  }

  // Parse SPL Token account amount (bytes 64..72 little-endian u64) from post-simulation account data
  let wsolDeltaLamports = 0n;
  const postAcc = simRes.value.accounts?.[0];
  if (postAcc && Array.isArray(postAcc.data) && postAcc.data[0]) {
    const raw = Buffer.from(postAcc.data[0], "base64");
    const postLamports = raw.readBigUInt64LE(64);
    wsolDeltaLamports = postLamports - preLamports;
  }

  return {
    ok: true,
    unitsConsumed: simRes.value.unitsConsumed ?? 0n,
    wsolDeltaLamports,
  };
}
