# Remembering depleted food sources

Agents now remember food they see or check and find empty. A retry delay lasts for half a simulated day, capped by the configured base regrowth delay. Seeing stock again clears a delay immediately. An empty source seen on the current tick also rules out starting or continuing a route to it. Agents can select another remembered source or look for food elsewhere. Distant targets can still turn out empty because an agent does not know current stock outside its observations.

Each agent stores at most 32 recent retry records. They persist across restarts. Earlier snapshots start with no retry records. The regression test recreates the conditions of the former loop, checks that the bird leaves, then compares continuation after saving and restoring.

## Matched outcomes

The control is the [earlier diagnostic run](food-diagnostics.md) at commit `4f24c8b`. Both versions use moisture-based regrowth. The nine 512 × 512 cases use the same three seeds, 12 founders, dates, and ten-day weather windows. The separate default-size check covers seven days with 50 founders and a 5,120 × 5,120 map.

| Scenario | Seed | Depleted targets chosen | Empty source at contact | Meals completed | Hunger deaths | Living at end |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Wet | 20260420 | 1,161 → 8 | 1,155 → 4 | 36 → 40 | 7 → 6 | 12 → 13 |
| Wet | 20260421 | 0 → 0 | 0 → 0 | 22 → 22 | 12 → 12 | 6 → 6 |
| Wet | 20260422 | 1,332 → 15 | 1,333 → 3 | 35 → 36 | 8 → 8 | 12 → 11 |
| Drought | 20260420 | 1,887 → 17 | 1,878 → 5 | 34 → 33 | 7 → 8 | 11 → 10 |
| Drought | 20260421 | 2,011 → 45 | 1,985 → 8 | 46 → 43 | 6 → 6 | 14 → 14 |
| Drought | 20260422 | 963 → 35 | 962 → 11 | 28 → 38 | 9 → 7 | 10 → 13 |
| Winter | 20260420 | 1,240 → 3 | 1,241 → 1 | 31 → 33 | 9 → 8 | 10 → 11 |
| Winter | 20260421 | 1,332 → 16 | 1,327 → 5 | 39 → 36 | 7 → 6 | 12 → 11 |
| Winter | 20260422 | 1,495 → 32 | 1,486 → 10 | 30 → 23 | 10 → 10 | 8 → 7 |
| Default-size smoke test | 20260420 | 0 → 0 | 0 → 0 | 125 → 125 | 0 → 0 | 50 → 50 |

Across the nine reduced-world cases, depleted targets chosen fell from 11,421 to 171. Hunger deaths were 75 → 71, and completed meals were 301 → 304. The share of final-day hungry observations with no local source was 87.3% → 89.8%. Local means within 24 cells on either axis. One agent may contribute multiple decisions or observations.

The change addresses repeated targeting of empty sources. Food access remains the next experiment. Compare a change to food search or placement against these same cases. The default-size run matched the previous travel, servings, and population outcomes across its first seven days. It covers one seed.

## Rerun the comparison

```bash
for seed in 20260420 20260421 20260422; do
  for scenario in wet drought winter; do
    node scripts/ecology-baseline.js "$scenario" "$seed" natural moisture 512 12 10 --food-diagnostics
  done
done
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 7 --food-diagnostics
```

The [raw results](food-retry.json) keep the counts by seed and season, including route changes and observations in the last day before a hunger death.
