// Pump.fun 6H Paper Sprint (Dec 15), entry e3.
//
// Wiring only. All trading decisions live in strategy.ts; this file
// hands the strategy to the kit SDK shim in vendor/makefun-bot.ts
// and does nothing else. Keeping main.ts this thin is deliberate:
// the harness replays batches through the shim, and any logic here
// would sit outside the strategy the tournament actually graded.
//
// Harness terms this bot was built against:
//   - 10 SOL of paper capital at the start of the window.
//   - At most 5 open positions at once.
//   - Each buy is capped at 1% of the coin's real SOL reserve per
//     batch, so a seed target is reached tranche by tranche over
//     many batches, never in one order.
//   - 2-slot fill latency: an order placed on this batch fills
//     against a later curve state, which is why strategy.ts sizes
//     sells under the real reserve instead of trusting the quote
//     at decision time.
//   - Scored on net PnL over a fresh 6h final window, with
//     guardrails of at least 20 round-tripped coins and max
//     drawdown at most 50%.
//
// DEFAULT_PARAMS is the e3 tournament point: the Dec 16 e2 shape
// (violent-momentum entry on an 8-15% pullback, equity-scaled seed
// and winner tiers, breadth lane) with denser partial banks
// (30% at 1.5x/2x/3x/5x/8x, rungs repeatable after a further 25%
// push), a faster smaller skim (15% every 3 slots above 1.8x), and
// pyramid adds gated on positive decayed flow. Dev grade-local:
// +35.32 SOL net, max drawdown 0.406, 930 fills over 37 coins.
// The live paid-10 dev cutoff at iteration time was +91.82 SOL, so
// this entry is still 56.5 SOL under it on dev; the final window
// is fresh and owes this bot nothing.
//
// No clock, environment, randomness, or network reads anywhere in
// the entry. The same batch sequence always produces the same
// orders, which is what makes the grade-local result reproducible
// byte for byte on regrade.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot({ onBatch: createStrategy(DEFAULT_PARAMS) });
