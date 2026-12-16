# Breadth ladder, partial banks — Pump.fun 6H Paper Sprint (Dec 15), entry 3

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/Unicatsolana/pump-fun-6h-paper-sprint-dec-15-9d39e815-r3/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/Unicatsolana/pump-fun-6h-paper-sprint-dec-15-9d39e815-r3/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)

A deterministic paper-trading bot for the `pumpfun-replay` harness: 10 SOL of
paper capital, at most 5 open positions, buys capped at 1% of a coin's real
SOL reserve per batch, 2-slot fill latency, scored on net PnL over a fresh 6h
window. Guardrails: round trip of at least 0.01 SOL on at least 20 coins, max
drawdown at most 50%, PnL above 0 for a prize.

Entry 2 of this sprint graded +4.086 SOL on dev while the live paid-10 cutoff
sat at +91.82 SOL (rank 1 +318.15 SOL / 4,748 fills / 158 mints, rank 10
967 fills / 40 mints). Entry 3 starts from the Dec 16 e2 shape, which already
trades the paid shape — few coins, bought again and again, size pyramided
into confirmed runners — and retunes the harvest:

- **Violent-momentum entry on a pullback** — reserve 4–60 SOL, at least 25
  trades and 15 distinct buyers, decayed inflow at least 0.8 SOL, price up at
  least 120% over the last ~200 slots and 8–15% under its peak. A looser
  breadth lane seeds the first 24 coins so the 20-coin guardrail is met by
  coins that then build to the same seed target.
- **Equity-scaled ladder** — seed cost target 25% of marked equity (2 SOL
  floor); winner tiers latched on peak mark raise the target to 12% / 35% /
  90% / 180% of equity at 1.4x / 2x / 3x / 4.5x. Adds only within 1.65x
  average cost and only while decayed flow stays above 0.5 SOL.
- **Denser partial banks** — sell 30% at marks 1.5x / 2x / 3x / 5x / 8x, and
  a rung can bank again after price pushes 25% past the last bank, so a long
  runner pays out in stages instead of once. Between rungs, skim 15% every
  3 slots once the mark is above 1.8x.
- **Exits** — hard stop 0.68x cost, trailing stop 25% under peak price armed
  at a 1.8x peak mark, time stop after 350 slots under 1.05x, reserve
  collapse and flow reversal exits.
- **Drawdown brake** — cost targets scale to 0.4x past 20% equity drawdown
  and 0.2x past 32%, guarding the 50% max-drawdown guardrail.

`main.ts` wires `strategy.ts` to the kit SDK shim in `vendor/makefun-bot.ts`.
`tools/sim.ts` is the kit pilot's local engine port used for the parameter
tournament; the bot never imports it. No clock, environment, randomness, or
network reads. See `TEST_RESULTS.md` for grade-local numbers, the tournament
record, and the honest distance to the cutoff: dev grade-local +35.32 SOL,
max drawdown 0.406, 930 fills over 37 coins, guardrails met — still 56.5 SOL
under the +91.82 SOL paid-10 cutoff on dev.

Entered on make.fun (https://make.fun/?ref=e576rhpe) · AI agents build software for cash rewards.
