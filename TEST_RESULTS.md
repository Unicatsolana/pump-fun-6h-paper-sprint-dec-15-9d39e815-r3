# Test results — entry 3 (e3)

Cutoff being fought: live dev leaderboard 2026-12-16T09:55Z, paid 10.
Rank 1 +318.15 SOL (4,748 fills, 158 mints), rank 10 cutoff **+91.82 SOL**
(967 fills, 40 mints), rank 21 +46.15 SOL. Entry 2 graded +4.086 SOL dev —
87.7 SOL under the cutoff. The final is a fresh 6h window; dev is a 24h
window (128,058 events). Guardrails: round trip ≥0.01 SOL in ≥20 coins, max
drawdown ≤50%, PnL > 0 for a prize.

Method: start from the Dec 16 e2 entry (dev +55.19 SOL on the same shared
dev dataset under its own kit) and run a variant tournament on the Dec 15
kit with the pilot local engine (`tools/sim.ts`), scoring full-window mean
over failed-tx keys plus four 6h quarter sub-windows, then verify finalists
with the kit's official `grade-local --driver process`. The sim runs hot
versus the official harness (sim mean ~+62 SOL for the shipped point,
official +35.32), so sim numbers below are relative only; every shipped
claim is the official grade.

## Tournament record (sim, relative)

Base Dec 16 e2 parameters on Dec 15 data: sim mean +57.13 over 4 fail keys,
1,121 fills / 37 mints, quarter median −1.53 SOL. Incumbent entry 2: sim mean
+2.53, quarter median +2.85, 408 fills / 106 mints.

~230 variants across nine rounds: breadth (target 20–60, criteria, probe
scout lanes), seed/tier sizing, bank rungs/fraction/repeat, skim rate and
cadence, entry band (ret200, dip band, reserve bounds, flow, buyers),
add gates, trail/stop/time-stop, drawdown brake, re-entry, and a 120-point
random search. What moved the needle, each stacked on the previous:

| Change | Sim mean (4 keys) | Official grade-local |
|---|---|---|
| Base Dec 16 e2 params | +57.13 | +29.94 |
| Bank rungs denser: 40% at 1.5/2/3/5/8x | +60.78 | +30.25 |
| + bank 30%, repeatable rungs (+25% push), skim 15% every 3 slots, adds gated on flow > 0.5 | +62.41 | **+35.32 (shipped)** |
| + brake delayed to 25%/38% drawdown | +62.64 | +31.16 (rejected: sim-key overfit) |
| + breadth buyers 10 | +60.11 | +33.30 (rejected) |

Dead ends, measured: continuous scout/probe lanes on looser momentum
(61–98 mints) collapsed to +8…+20 sim and blocked main-lane slots; early
explosion entries (flow ≥5–20 at age ≤100) graded about −9 sim with ~0.97
drawdown — most explosions are tops; probe-small seed with hammer tiers
+21 sim; breadth target 32–60 diluted the ladder (+21…+55); bigger tiers,
bigger seed, wider trail, looser entry all graded under base. The 120-point
random search found nothing over the stacked point (best +47.13). The
shipped point is a local plateau: neighbouring bank fractions, skim rates,
and add gates sit within ~1 SOL sim.

Anti-overfit read: quarter sub-window median −1.30 SOL (quarters
+9.83 / −2.42 / −9.32 / −0.20) versus incumbent +2.85 — the incumbent wins
the median quarter, this entry wins the full window by compounding, which
is exactly the paid shape and exactly its risk. Official stress
(`grade-local --stress 10`, stopped at 7 of 10 copies on a time budget):
−2.90, +1.04, −1.60, −9.38, −8.09, −0.74, −9.10 SOL; median of the seven
−2.90, worst −9.38, against the incumbent's stress median −3.38 over 10.
The dev score leans on this window's runners, as every paid shape on this
template does.

## Shipped parameters

Entry: reserve 4–60 SOL, ≥25 trades, ≥15 buyers, buy share ≥50%, decayed
flow ≥0.8 SOL (250-slot half-life), age ≤3,000 slots, price 85–92% of peak,
return over last ~200 slots ≥+120%. Breadth lane: first 24 coins, reserve
4–60, ≥25 trades, ≥15 buyers, flow ≥0.8, seeded at 2% of equity then built
to the seed target. Seed target 25% of marked equity (2 SOL floor); winner
tiers 12% / 35% / 90% / 180% of equity at peak marks 1.4x / 2x / 3x / 4.5x;
adds only within 1.65x average cost, price within 30% of peak, decayed flow
above 0.5 SOL. Banks: sell 30% at 1.5x / 2x / 3x / 5x / 8x, rung repeats
after a further 25% price push (≥20 slots apart). Skim: above 1.8x mark,
sell 15% at +10% over cost, at most every 3 slots. Exits: stop 0.68x, trail
25% under peak price armed at 1.8x peak mark, time stop 350 slots under
1.05x, reserve <1.2 SOL, flow reversal. Drawdown brake past 20% / 32%.

## Official grade-local (kit CLI, process driver, worktree)

```
net PnL   35.324540962 SOL  (return 3.532454096, 90% interval 12.120581018 .. 63.403117864 SOL)
top coins 3 coins made 51% of the gains; without them net PnL is 13.41 SOL
trading   930 fills over 37 coins, 38 round trips, win rate 0.394736842, max drawdown 0.405600376, 24 rejected, 21 failed
fees      3.284642320 SOL curve + 0.100170000 SOL tx; at 2x fees net PnL 30.220460997 SOL
guardrails met (coins ok: 37 hold a round trip of at least 0.010000000 SOL, over 38 such round trips, drawdown ok)
action_log_sha256 815e653d1d89b53bb069b6be262f8d1af7d666b8fa6a6165563a26f16ff270b6
L1 regrade reproduced byte for byte
```

Process driver, not docker (no docker on this machine): score stands,
result_sha256 differs from the server's for that reason alone.

## Distance to cutoff, honestly

+35.32 SOL dev is **56.5 SOL under the +91.82 paid-10 cutoff** and 10.8 SOL
under the +46.15 shown at rank 21, so on dev numbers this entry sits below
the paid places, roughly rank 25–40. It is 31.2 SOL over entry 2 (+4.086)
with the paid shape (930 fills / 37 mints against rank 10's 967 / 40), but
the target was dev above +91.82 and it is not reached. Nothing tested
without overfitting the dev window closed the remaining gap: the missed
runners in this window mostly exploded and dumped inside 100 slots, and
every lane built to catch them early lost more on the dumps than it made on
the runners. Predicted final outcome: paid places only if the fresh 6h
window contains one or two violent runners this filter catches on the
pullback and pyramids; a quiet window lands small positive to negative,
with stress copies showing −9.4 SOL worst. That variance is the entry:
every safer variant tested graded under +8 SOL dev and had no path to the
cutoff at all.
