# Why hungry agents miss meals

**Food was usually absent around agents approaching starvation in the 512-cell tests.** In the final simulated day before 75 hunger deaths, 87.3% of hungry observations had no food source within 24 cells on either axis. 4.5% had only empty sources, and 8.2% had stocked food outside the agent's current sight.

**When agents did have a remembered destination, they often selected an empty source.** That happened in 11,421 of 12,178 remembered-target decisions. These are decisions, so a single bird at a bush can generate many of them. Perception refreshes memories of depleted food, while the target picker ranks food memories by confidence and recency. If the bird is already at an empty bush, it can pick it again on a later tick and remain in place. A controlled test reproduces that sequence.

## Observations by scenario and seed

Each row samples hunger at or above the food-seeking threshold every 13 ticks. The food columns use the observations without a carried fruit. Local food is measured in the wrapped square extending 24 cells on each axis. A stocked source can be outside vision range, behind the agent, or occluded. Resting agents have no fresh scan. The optional probe reads live stock and uses a separate deterministic store for static positions.

| Scenario | Seed | Samples without fruit | No local source | Only empty | Stocked, out of sight | Stocked, in sight | Stocked, no scan | Hunger deaths |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Wet | 20260420 | 1,742 | 85.0% | 5.9% | 8.7% | 0.5% | 0.1% | 7 |
| Wet | 20260421 | 2,199 | 87.7% | 0.6% | 11.5% | 0.1% | 0.0% | 12 |
| Wet | 20260422 | 1,897 | 82.2% | 6.1% | 11.1% | 0.6% | 0.1% | 8 |
| Drought | 20260420 | 2,074 | 82.4% | 7.7% | 9.6% | 0.2% | 0.0% | 7 |
| Drought | 20260421 | 2,198 | 80.3% | 8.6% | 10.4% | 0.7% | 0.0% | 6 |
| Drought | 20260422 | 2,301 | 86.2% | 4.0% | 9.4% | 0.4% | 0.0% | 9 |
| Winter | 20260420 | 2,070 | 82.9% | 6.0% | 10.6% | 0.5% | 0.0% | 9 |
| Winter | 20260421 | 2,164 | 83.2% | 5.5% | 10.2% | 0.9% | 0.1% | 7 |
| Winter | 20260422 | 2,060 | 82.3% | 6.7% | 10.2% | 0.7% | 0.1% | 10 |
| Default-size smoke test | 20260420 | 211 | 17.5% | 0.0% | 46.4% | 35.1% | 0.9% | 0 |

The default-size run had no local source in 17.5% of observations without a carried fruit. It had stocked food outside the agent's sight in 46.4%. All 50 agents survived the seven-day run, and the empty-source selection loop did not appear during that window. Treat those readings as early food-access evidence for one larger map.

## Where the food-seeking sequence stalled

| Recorded event | 512-cell scenarios combined | Default-size smoke test |
| --- | ---: | ---: |
| Food goals selected | 31,859 | 247 |
| Depleted source selected | 11,421 | 0 |
| Empty remembered source at contact | 11,367 | 0 |
| Direct route search returned no route | 229 | 3 |
| Route segment ended short of its remembered target | 282 | 39 |
| Entered a queue for an occupied source | 4 | 0 |
| Source depleted while the agent was queued | 0 | 0 |
| Completed direct or carried meal | 301 | 125 |

Source contact includes agents that were already standing beside the source. A bounded route search can reject a destination due to terrain, occupancy, or its search limit. A guided segment can end before reaching the target and be continued by a later decision. Counts overlap across stages. They measure where time and decisions are spent, and cannot attribute each death to one event.

## Next experiment

Suppress repeat selection of a source after an agent observes it is empty, then let that agent continue searching or approach another source. Rerun the same scenarios and compare hunger deaths and time spent at empty food. Separately test food distribution or longer-range discovery if agents still spend most of their critical time with no food nearby.

## Reproduce the measurements

These measurements used commit `4f24c8b`. The [food retry comparison](food-retry.md) reruns these scenarios after changing how agents remember empty sources.

The ten-day wet, drought, and winter runs use the same three seeds, 512 × 512 worlds, and 12 founders as the seasonal comparison. The default-size run uses a 5,120 × 5,120 map and 50 founders for seven days. It only covers one seed and the first week. Every completed run matched the prior baseline in births, deaths, travel, servings, and daily stock observations. The offline diagnostics add no API endpoints or saved state.

```bash
for seed in 20260420 20260421 20260422; do
  for scenario in wet drought winter; do
    node scripts/ecology-baseline.js "$scenario" "$seed" natural moisture 512 12 10 --food-diagnostics
  done
done
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 7 --food-diagnostics
```

The [raw results](food-diagnostics.json) include event, access, needs, and final-day counts split by seed and calendar season. A weather window can span two seasons. Final-day observations are grouped by season of death. See the [earlier measurements](seasonal-ecology.md) for the corresponding uninstrumented runs.
