import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from "@solana-program/compute-budget";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  address,
  appendTransactionMessageInstructions,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  fetchJsonParsedAccounts,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type IInstruction,
  type KeyPairSigner,
} from "@solana/kit";
import { CONFIG, rpc } from "../config/env.js";
import { buildKaminoFlashLoanIxs, type KaminoFlashContext } from "./kamino.js";

const JITO_TIP_ACCOUNTS: Address[] = [
  address("96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5"),
  address("HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe"),
  address("Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY"),
  address("ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49"),
];

function pickRandomJitoTipAccount(): Address {
  return JITO_TIP_ACCOUNTS[
    Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)
  ];
}

export async function fetchLookupTables(
  lutAddresses: Address[],
): Promise<Record<Address, Address[]>> {
  const unique = [...new Set(lutAddresses)];
  if (unique.length === 0) return {};

  const accounts = await fetchJsonParsedAccounts(rpc, unique);
  const tableMap: Record<Address, Address[]> = {};

  for (const acc of accounts) {
    if (
      acc.exists &&
      acc.data &&
      typeof acc.data === "object" &&
      "parsed" in acc.data
    ) {
      const parsed = acc.data.parsed as { info?: { addresses?: string[] } };
      if (parsed.info?.addresses) {
        tableMap[acc.address] = parsed.info.addresses.map((a) => address(a));
      }
    }
  }
  return tableMap;
}

export async function buildArbTransaction(params: {
  signer: KeyPairSigner;
  kaminoCtx: KaminoFlashContext;
  borrowAmountLamports: bigint;
  swapInstructions: IInstruction[];
  lookupTableAddresses: Address[];
  includeJitoTip: boolean;
}) {
  const {
    signer,
    kaminoCtx,
    borrowAmountLamports,
    swapInstructions,
    lookupTableAddresses,
    includeJitoTip,
  } = params;

  // 1. ComputeBudget instructions sit at index 0 and index 1
  const cuLimitIx = getSetComputeUnitLimitInstruction({
    units: CONFIG.cuLimit,
  });
  const cuPriceIx = getSetComputeUnitPriceInstruction({
    microLamports: CONFIG.cuPriceMicroLamports,
  });

  // 2 & 4. Kamino Flash Borrow (index 2) & Flash Repay (index 3 + swaps.length)
  const { flashBorrowIx, flashRepayIx } = buildKaminoFlashLoanIxs(
    kaminoCtx,
    signer,
    borrowAmountLamports,
    2,
  );

  // 5. Optional Jito tip transfer
  const trailingIxs: IInstruction[] = [];
  if (includeJitoTip && CONFIG.jitoTipLamports > 0n) {
    trailingIxs.push(
      getTransferSolInstruction({
        source: signer,
        destination: pickRandomJitoTipAccount(),
        amount: CONFIG.jitoTipLamports,
      }),
    );
  }

  const allInstructions: IInstruction[] = [
    cuLimitIx,
    cuPriceIx,
    flashBorrowIx,
    ...swapInstructions,
    flashRepayIx,
    ...trailingIxs,
  ];

  const [{ value: latestBlockhash }, addressesByLookupTable] =
    await Promise.all([
      rpc.getLatestBlockhash({ commitment: "confirmed" }).send(),
      fetchLookupTables(lookupTableAddresses),
    ]);

  const txMessage = pipe(
    createTransactionMessage({ version: 0 }),
    (msg) => setTransactionMessageFeePayerSigner(signer, msg),
    (msg) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, msg),
    (msg) => appendTransactionMessageInstructions(allInstructions, msg),
    (msg) =>
      compressTransactionMessageUsingAddressLookupTables(
        msg,
        addressesByLookupTable,
      ),
  );

  return signTransactionMessageWithSigners(txMessage);
}
