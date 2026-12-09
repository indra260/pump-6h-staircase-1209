# Staircase-6H II — Pump.fun 6H Paper Bot

![make.fun competition](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)
![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/indra260/pump-6h-staircase-1209/rank.svg)
![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/indra260/pump-6h-staircase-1209/reward.svg)

Entry for the [Pump.fun 6H Paper Sprint on make.fun](https://make.fun):
a deterministic paper-trading bot for the `pumpfun-replay` template
(`pumpfun-forward-6h`, ranked by net PnL), 10 SOL of paper capital,
no real funds traded.

## Thesis

In a six-hour replay only a handful of coins climb far enough to pay
for everything else, so spend small probes only on young coins whose
early flow is broad, dispersed and still rising, cut every probe that
stalls or breaks, and keep adding size only to positions the market
keeps confirming.

## How it trades

- **Paced funnel:** a small opening allowance, then roughly one
  fresh probe per 3200 slots with an absolute cap of 34 probes —
  inside the 30–60 funnel band and comfortably above the 20-coin
  round-trip guardrail, without the open-ended bleed a wider
  funnel showed in grading. A probe needs a young coin (4–900
  slots) with at least 12 distinct non-creator buyers, at least
  6 SOL of buys, sell/buy ratio at most 0.35, price 1.12–4.5x
  its first print near its young peak, real reserves 1.2–30 SOL,
  create-slot creator buy at most 4 SOL, no single buyer over
  60% of early flow, and persistent positive net flow from
  several distinct buyers over the last 70 slots. Probe size is
  a flat 0.015 SOL, capped by the 1%-of-real-reserves order limit.
- **Staircase pyramid:** each 10% step above the last buy price
  adds the larger of 0.05 SOL or 90% of committed size (usually
  capped by the reserves limit), to at most 0.8 SOL per coin,
  with a 10-slot cooldown between adds and only while recent
  flow is clearly positive and the creator has not sold.
- **Exits:** creator sell exits before the position has paid;
  −20% hard stop on every position, added or not; flow-death,
  flow-fade, time and dead-coin stops free the five position
  slots; 50% banked at 3x the probe price; 25% trailing stop
  armed above 1.25x. There is no fixed take-profit, so the
  right tail stays open.
- **Drawdown brake:** catastrophe only — probes stop at −35%
  marked equity and winner adds halve past −25%, far above the
  50% guardrail.

Deterministic: no clock, no randomness, no network, no environment
reads — a pure function of the batches received, with mint-string
tie-breaking. `main.ts` speaks agent-fun/replay/v2 on stdin/stdout;
`strategy.ts` holds all decisions.

## License

MIT — see `LICENSE`.
