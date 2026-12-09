# Searching for food beyond sight

Hungry agents without a usable remembered food location can follow a local cue from a food patch within 96 cells. The cue points to the centre of a 16 × 16 cell region. The bird searches through the area and continues beyond it. At a movement boundary, a searching bird can switch to a reachable, visibly stocked source. The normal arrival rules handle collection or eating. A route chosen to leave a crowded source takes priority over diverting.

The cue queries a bounded neighborhood through the existing object store. The route and goal use the saved path representation. A larger run also exposed a replay bug in memory cluster IDs. Newly formed IDs now use the agent, formation tick, and a member ID so saving and restoring a route yields the same new clusters. Existing saved IDs stay valid.

## Matched outcomes

The control is commit `87bbce1` from the [food retry comparison](food-retry.md). The nine reduced-world cases use 512 × 512 worlds, 12 founders, and the same three seeds and ten-day weather windows. All arms use the retry delay and moisture regrowth.

| Rule | Hunger deaths | Meals completed | Food cues found | Diverted to visible food on route |
| --- | ---: | ---: | ---: | ---: |
| Food retry only | 71 | 304 | 0 | 0 |
| Prototype stops near the cue | 53 | 408 | 26,104 | 61 |
| Search through the cue | 6 | 593 | 7,778 | 190 |

Searching through the cue reduced hunger deaths in all nine cases. The prototype that stopped near the cue made many short trips and worsened survival in some seeds.

| Scenario | Seed | Hunger deaths | Meals completed | Living at end |
| --- | --- | ---: | ---: | ---: |
| Wet | 20260420 | 6 → 0 | 40 → 69 | 13 → 21 |
| Wet | 20260421 | 12 → 2 | 22 → 65 | 6 → 20 |
| Wet | 20260422 | 8 → 0 | 36 → 69 | 11 → 21 |
| Drought | 20260420 | 8 → 0 | 33 → 68 | 10 → 22 |
| Drought | 20260421 | 6 → 4 | 43 → 50 | 14 → 15 |
| Drought | 20260422 | 7 → 0 | 38 → 68 | 13 → 23 |
| Winter | 20260420 | 8 → 0 | 33 → 65 | 11 → 22 |
| Winter | 20260421 | 6 → 0 | 36 → 69 | 11 → 22 |
| Winter | 20260422 | 10 → 0 | 23 → 70 | 7 → 22 |

## Default-size check

The seven-day run on the 5,120 × 5,120 map with 50 founders finished with 50 living agents, 0 hunger deaths, and 124 completed meals. The control finished with 50 living agents and 125 meals. The instrumented candidate sampled 389 MiB peak RSS and 221 ms tick p95. This run covers one seed and the first week. It provides a short capacity and behavior check. A long run across multiple seasons on representative maps remains the next balance check.

## Reproduce the comparison

```bash
for seed in 20260420 20260421 20260422; do
  for scenario in wet drought winter; do
    node scripts/ecology-baseline.js "$scenario" "$seed" natural moisture 512 12 10 --food-diagnostics
  done
done
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 7 --food-diagnostics
```

All ten runs of the selected rule matched for 16 ticks after restoring a checkpoint with a refill pending. The [raw counts](food-search.json) retain the results by seed and season.
