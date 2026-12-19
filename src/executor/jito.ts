import {
  getBase64EncodedWireTransaction,
  type FullySignedTransaction,
} from "@solana/kit";
import { CONFIG } from "../config/env.js";

export async function sendJitoBundle(
  signedTx: FullySignedTransaction,
): Promise<string> {
  const base64Tx = getBase64EncodedWireTransaction(signedTx);

  const response = await fetch(CONFIG.jitoBlockEngineUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "sendBundle",
      params: [[base64Tx], { encoding: "base64" }],
    }),
  });

  const json = (await response.json()) as { result?: string; error?: unknown };
  if (!response.ok || json.error || !json.result) {
    throw new Error(
      `Jito sendBundle failed: ${JSON.stringify(json.error ?? json)}`,
    );
  }

  return json.result;
}
