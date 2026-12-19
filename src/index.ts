import { CONFIG, loadWalletSigner } from "./config/env.js";
import { CircuitBreaker } from "./config/circuitBreaker.js";
import { scanForOpportunity } from "./watcher/scanner.js";
import { initKaminoContext } from "./builder/kamino.js";
import { findArbRoute } from "./builder/router.js";
import { buildArbTransaction } from "./builder/tx.js";
import { simulateArbTransaction } from "./executor/simulate.js";
import { sendJitoBundle } from "./executor/jito.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const signer = await loadWalletSigner();
  const breaker = new CircuitBreaker();
  let kaminoCtx = await initKaminoContext(signer);

  console.log(
    `Initialized | Wallet: ${signer.address} | WSOL ATA: ${kaminoCtx.userWsolAta}`,
  );

  setInterval(async () => {
    try {
      kaminoCtx = await initKaminoContext(signer);
    } catch (err) {
      console.error("Background Kamino refresh error:", err);
    }
  }, 60_000);

  while (true) {
    if (!breaker.canExecute()) {
      console.error(`Circuit breaker halted bot: ${breaker.getStatus()}`);
      break;
    }

    try {
      const opp = await scanForOpportunity();
      if (!opp) {
        await sleep(200);
        continue;
      }

      const route = await findArbRoute(signer, opp.borrowAmountLamports);
      if (!route) {
        await sleep(200);
        continue;
      }

      const signedTx = await buildArbTransaction({
        signer,
        kaminoCtx,
        borrowAmountLamports: opp.borrowAmountLamports,
        swapInstructions: route.swapInstructions,
        lookupTableAddresses: route.lookupTableAddresses,
        includeJitoTip: !CONFIG.dryRun,
      });

      const sim = await simulateArbTransaction(signedTx, kaminoCtx.userWsolAta);
      if (!sim.ok) {
        console.warn(`Sim reverted (${sim.unitsConsumed} CUs): ${sim.error}`);
        breaker.recordFailure(sim.error);
        await sleep(500);
        continue;
      }

      console.log(
        `Sim OK | CUs: ${sim.unitsConsumed} | WSOL Delta: ${sim.wsolDeltaLamports}`,
      );
      breaker.recordSuccess(sim.wsolDeltaLamports);

      if (CONFIG.dryRun) {
        await sleep(2000);
        continue;
      }

      if (sim.wsolDeltaLamports >= CONFIG.minNetProfitLamports) {
        const bundleId = await sendJitoBundle(signedTx);
        console.log(`Submitted Jito bundle: ${bundleId}`);
      }
    } catch (err) {
      console.error("Loop error:", err);
      breaker.recordFailure(err);
      await sleep(1000);
    }
  }
}

main();
