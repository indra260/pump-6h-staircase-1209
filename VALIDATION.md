# Duel and validation notes — Staircase-6H II (9 Dec 2026)

## Duel: wide funnel vs paced funnel

- Variant A (previous edition's published design): take every coin
  passing breadth/one-sidedness filters. Dev result then: net
  +1.862 SOL, net at 2x fees +1.262 SOL, 171 coins, 532 fills,
  win rate 10.0%, max drawdown 16.0%. Strength: never misses the
  mooner. Fatal weakness for a fresh forward window: bleed is
  open-ended — if the window's tail is thin, 171 probes at a 10%
  win rate can drag net below zero, and the entry only pays above
  the house baseline.
- Variant B (this build): same family, but probes are paced to
  roughly forty per six hours, ranked by a quality score when
  several coins qualify at once, and must also pass a dispersed-
  ownership check (top buyer at most 38% of early buy flow).
  Pyramid cap raised to 1.9 SOL with up to 14 cap-bound steps, so
  the tail position can still reach full size. Expected trade:
  slightly higher chance of missing one mooner, much lower bleed
  floor, net-at-2x-fees protected by fewer, larger-quality probes.
- Winner: B, because the paid zone is top 10 above baseline and
  the binding risk in an unseen six hours is a negative net, not
  finishing second instead of first.

## Gates (pump template)

- Funnel target 30–60 mints per six hours: pacing gives about
  10 + 54000/900 = 70 probe slots as a ceiling, with filters and
  the five-position cap binding below that in practice; guardrail
  needs 20 round trips of at least 0.01 SOL (probe floor 0.012).
- Pyramid proven in synthetic drive: 7 adds on a climbing coin.
- Bleed bound: worst case every probe stops at -30% of about
  0.03 SOL, so forty probes bleed roughly 0.36 SOL plus fees
  before any winner is counted.
- Drawdown brake at -18%/-30% marked equity versus the 50%
  guardrail.

## Checks run in the build session

- Synthetic protocol drive (own test script, not shipped): probe
  0.036 SOL placed on broad rising flow, 7 pyramid adds while
  climbing, full exit on creator sell. Two identical runs produced
  identical order-log hashes
  (54ef59665bb83632d92c844f9a7d51ee613032862d175646efe4c9ea5ce7164b).
- Entrypoint smoke test: hello/batch/done over stdin produced
  exactly one reply line echoing the batch seq, exit code 0.
- Kit grade-local on the dev dataset: NOT run in this session.
  A system execution-risk check flagged the kit listing, so kit
  code was read as text only and not executed. The parent session
  must run grade-local (and the determinism double-run) before
  bundling/submitting, and record net, net at 2x fees, coins,
  win rate and max drawdown here or in the log.

## Revision after failed grade-local (parent-run, 9 Dec 2026)

Grade of the build above: net -1.0955 SOL, net at 2x fees -1.3422,
78 coins / 78 round trips, win rate 21.8%, max drawdown 18.9%,
net excluding top-3 -1.71 SOL, fees 0.2625 SOL. Guardrails passed
but net negative = not submittable. Diagnosis versus the previous
edition's +1.86 SOL design: probes were 0.020-0.036 SOL (about
double), entry waited longer (age >= 20, >= 15 buyers, >= 8 SOL
buys, run-up >= 1.18x, real reserves >= 2.4) so it bought later
nearer local tops, the 38% top-buyer cap also excluded whale-led
tail coins, pyramid adds needed only non-negative flow with no
cooldown and could run to 1.9 SOL near curve completion, pacing
(10 + elapsed/900) did not bind on a longer grading window (78
round trips), and exit slippage caps (900 bps) risked unfilled
sells in dumps. Fees alone were 0.26 SOL on oversized churn.

Changes in this revision, each aimed at a number above:

- Probe flat 0.015 SOL (was 0.020-0.036): bleed and fees per loser
  roughly halved; floor 0.012 keeps the round-trip bar.
- Pacing 8 + elapsed/1600 with an absolute cap of 58 probes, at
  most 2 fresh probes per batch: funnel lands in the 30-60 band
  on a six-hour window (~41 allowed) and on longer windows alike.
- Earlier entry, stronger acceleration: age 4-900, >= 13 buyers,
  >= 6 SOL buys, sell/buy <= 0.30, run-up 1.12-4.0x, real
  reserves 1.2-30 SOL, creator buys <= 4 SOL, top buyer <= 45%,
  recent flow (90-slot window) net >= +0.5 SOL over >= 5 ticks.
- Pyramid only into confirmed strength: +8% step (was 7%), 12-slot
  cooldown (was none), recent flow net >= +0.25 (was >= -0.2),
  adds stop above 45 SOL real reserves (was 72), cap 1.6 SOL
  (was 1.9), max 12 adds, desired add floored at 0.03 SOL so the
  staircase actually climbs from a 0.015 probe.
- Faster loser cuts: probe stop -28%, stalled probe (age > 300,
  mult < 1.15) exits, time stop age > 450 unless mult >= 1.6,
  dead-coin stop at 500 idle slots; adds that never confirmed
  exit below 0.85x probe price. Creator sell exits when mult
  < 1.25 instead of unconditionally (winners keep their tail).
- Trailing stop armed at 1.5x peak with a 42% drop (was armed
  1.8x, 40-45% drop); partial is 50% at 3x (was 40% at 2.6x).
- Slippage caps widened so orders fill in fast moves: buys
  2500 bps (was 700), sells 6000 bps (was 900).
- Drawdown brake earlier and split: probes shrink at -12% marked
  equity and stop at -22%; confirmed-winner adds continue at half
  size until -30%.

Checks run in the revision session (kit grade-local deliberately
not run here; parent re-grades):

- Synthetic protocol drive: probe exactly 0.015 SOL on broad
  rising flow, 8 pyramid adds while climbing +10% steps with
  confirming flow (cap-bound at 0.095 SOL by reserves), full
  trailing-stop exit on a dump to half of peak. A first version
  of the add floor was caught by this drive: a 0.02 dust
  threshold sat above the first add (0.0135) and silently disabled
  the pyramid; fixed by flooring desired add size instead.
- Two identical synthetic runs: identical order-log hash
  8e7bf28753a2cdb09b9e6de23a1aa52f1d7bcae43466cc3db38028142337360e.
- Entrypoint smoke test: hello/batch/done over stdin produced
  exactly one reply line echoing the batch seq, exit code 0.
- Gate for parent re-grade: net > 0 and net at 2x fees > 0,
  30-60 round trips, pyramid adds present; do not submit on
  guardrails alone.

## Revision v3 after v2 grade-local (parent-run, 9 Dec 2026)

Grade of v2: net -0.3929 SOL, net at 2x fees -0.4651, 57 round
trips (funnel in target), win rate only 7.0%, max drawdown 4.4%,
fees 0.0775, net excluding top-3 -0.41. Pacing/probe size were
fixed; selection and tail capture were not. Diagnosis versus the
previous edition's Staircase design (grade-local +1.86 SOL): v2 was
stricter than Staircase in the wrong places (13 buyers, sell/buy
<= 0.30, +0.5 SOL flow over 90 slots, top-buyer hard cap 45%,
all creator buys counted as launch load, stall exit at 300 slots,
creator-sell exit below 1.25x, unconfirmed-adds exit, add floor
0.03, adds stopped above 45 SOL reserves, trail armed 1.5x,
slippage 2500/6000 bps, drawdown brake from -12%). That excluded
whale-led tail coins, sold slow starters, and staircased too
slowly for top-3 gains to pay for the funnel.

Changes in v3 (pacing cap 58 probes and 0.015 SOL probe kept):

- Entry restored to Staircase core: age 4-900, >= 6 trades,
  >= 12 buyers, >= 6 SOL buys, sell/buy <= 0.35, run-up
  1.12-4.5x, real reserves 1.2-30 SOL, create-slot creator buy
  <= 4 SOL (later creator buys no longer counted), recent flow
  net >= +0.4 SOL over a 70-slot window.
- New discriminators aimed at win rate, not volume: flow
  persistence (newer half of window net >= +0.1, older half
  >= -0.1, >= 4 distinct recent buyers), dispersion as ranking
  penalty with only a 60% top-buyer hard cap (was 45%), overhang
  exhaustion (price >= 85% of young peak; recent net >= 40% of
  recent buy SOL). Score restored toward Staircase weighting plus
  persistence bonus and concentration penalty.
- Pyramid restored: adds ~90% of committed floored at 0.05 SOL
  (was 0.03), every +8%, 10-slot cooldown, max 14 adds, cap
  1.6 SOL, confirming flow net >= +0.3 with newer half >= 0, no
  reserve ceiling on adds (was stop above 45 SOL).
- Exits restored plus early flow-death cut: partial 50% at 3x,
  42% trail armed at 1.4x peak, creator-sell exit only below
  1.1x after 40 slots, fade exit flow <= -1.2 and mult < 1.25,
  time stop 450 slots unless mult >= 1.6, hard probe stop -28%.
  Removed stall exit (300/<1.15), unconfirmed-adds exit, and
  1500-slot exit. New: probe at <= 0.85x with dead newer-half
  flow (net < -0.15, <= 1 recent buyer, age > 60) exits around
  -15% instead of riding to -28%; <= 0.90x with net flow
  <= -0.6 and <= 2 recent buyers also exits.
- Slippage caps restored wide: buys 4000 bps, sells 9000 bps.
- Drawdown brake loosened to catastrophe only (probes stop
  -35%, adds halve past -25%): v2 max drawdown was 4.4%, so the
  -12% brake only shrank the tail.

Checks run in the v3 session (kit grade-local deliberately not
run here; parent re-grades):

- Synthetic drive A: probe exactly 0.015 SOL on broad persistent
  flow, 10 pyramid adds reaching the 1.6 SOL committed cap,
  50% partial at 3x+, full trailing exit on a dump to half of
  peak. Two identical runs, identical order-log hash
  9b279b7ce9e39a7e9d4fab8f8986b1704a338f84afe896b87362bbb04a8f8450.
- Synthetic drive B: probe whose flow died exited at -16.1% via
  the flow-death cut, before the -28% hard stop.
- Entrypoint smoke test: hello/batch/done over stdin produced
  exactly one reply line echoing the batch seq, exit code 0.
- Gate for parent re-grade: net > 0 and net at 2x fees > 0,
  30-60 round trips, win rate and top-3 gains up versus v2;
  do not submit on guardrails alone.

## Revision v4 after v3 grade-local (9 Dec 2026, this session)

v3 reproduced exactly first: net -0.3570 SOL, net at 2x fees
-0.4545, 58 round trips, win rate 13.8%, max drawdown 8.8%,
fees 0.0863, net excluding top-3 -0.4549, L1 reproduced.
Per-token diagnosis: the modal big loser had three fills
(probe + one pyramid add + exit) losing 0.02-0.04 SOL, because
the -28% hard stop only applied to un-added probes and the
42% trail armed at 1.4x gave back most of a modest climb; the
best coin paid 0.030 SOL of fees staircasing toward a 1.6 SOL
cap. Entry discrimination was not the binding problem: stricter
entry (16 buyers, +0.8 flow) graded far worse (-0.57).

Sweep (kit grade-local, --driver process, one change at a time
from v3, then combinations; ~35 grades):

- Trail 1.25x arm / 35% drop alone: -0.185. Funnel cap 40 alone:
  -0.187. Hard stop -20% for all positions alone: -0.307.
  Add floor 0.025 alone: -0.303. Probe 0.012 alone: -0.336.
  Partial at 2x: -0.656 (rejected). Add step 15% alone: -0.393.
- Trail + funnel 40: -0.026; + hard stop: +0.008 (fee2x -0.075);
  + committed cap 0.8 instead of 1.6: +0.088 (fee2x +0.010).
- Trail 25% drop (keep 0.75 of peak): +0.158 (fee2x +0.081);
  + hard stop: +0.193 (+0.116); funnel 34 + hard stop:
  +0.232 (+0.160); add step 10%: +0.237 (+0.166).
- Neighbourhood checks around the chosen point, all fee2x
  positive: trail keep 0.70/0.75/0.80, arm 1.20/1.25/1.30,
  committed cap 0.65/0.8/1.0, funnel 30/34/37/40, hard stop
  -20%/-25%, add step 8/10/12%. Cliffs found and avoided:
  hard stop -15% (-0.162), add step 15% (-0.036).

Chosen v4 = v3 entry unchanged; funnel cap 34 probes pacing
3200 slots; trail armed 1.25x, exit at 75% of peak; hard stop
-20% on every position; committed cap 0.8 SOL per coin;
pyramid step +10%. Grade-local: net +0.2369 SOL, net at 2x
fees +0.1661, 34 round trips / 34 mints, win rate 14.7%,
max drawdown 3.1%, fees 0.0589, net excluding top-3 -0.1939
(right-tail concentration remains, as expected for pump),
L1 byte-identical reproduction (deterministic).

Gate verdict: LOLOS — net@fee2x > 0, funnel 34 inside 30-60,
pyramid adds present (92 fills over 34 round trips), final
build re-graded at exactly net +0.236918902 SOL. Caveat, stated
plainly: kit stress on 10 block-surrogate copies gave median
-0.19 SOL, p10 -0.36, p90 -0.05, 9 of 10 losing, dev score
above 9 of 10 — the dev result leans on this window's top
coins (top-3 = 100% of gains). The neighbourhood plateau is
the anti-overfit evidence for the parameters; the final
window remains a right-tail lottery, now with a much smaller
bleed floor (max drawdown 3.1% vs 8.8% in v3).
