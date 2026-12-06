# Seasonal ecology and food regrowth

This measurement uses the three existing baseline seeds, 20260420–20260422. The moisture rule runs once, when an eligible source is depleted. At the default 500-tick refill time, red berries and blueberries refill in 475–540 ticks and forest mushrooms in 440–560 ticks. The existing timer and stock are saved with the world. The [climate model](../CLIMATE_MODEL.md#humidity) describes which food sources and timers are affected.

## Moisture survey

The survey used the default 5,120 × 5,120 world at midday on the 31st day of each season. It sampled a fixed grid every 64 cells. Near-water sites were on land with at least one submerged sample 8 or 24 cells away in a cardinal direction. Inland sites had neither and were at least 2 m above sea level.

| Season | Near-water median soil moisture across seeds | Inland median soil moisture across seeds | Near-water median air humidity across seeds | Inland median air humidity across seeds |
| --- | ---: | ---: | ---: | ---: |
| Spring | 37–60 | 30–56 | 48% | 43% |
| Summer | 31–59 | 25–56 | 48–81% | 44–77% |
| Autumn | 43–74 | 37–71 | 33–92% | 29–87% |
| Winter | 54–75 | 48–73 | 91–92% | 87% |

Each seasonal comparison includes 168–258 near-water locations and 5,858–6,016 inland locations per seed. The near-water median was 2–7 soil moisture points higher than inland in the same seed and season. Recent weather caused a wider range. All three sampled winter dates happened to be rainy, so those air readings describe these dates. The soil scale is a simulation index. The neutral refill point of 45 sits within the observed range and leaves room for both wet and dry responses.

## Reproduce the checks

The offline runner starts no server or timer and uses scratch snapshots. It measures paired worlds with identical seeds, starting locations, clock dates, and food definitions. The control keeps the fixed refill delay. Wet and drought cases use the rainiest and driest ten-day spans selected by seeded weather within year one. Heatwave count breaks drought ties. Winter starts on the first day of winter. The stress tests start with fresh needs and full food stock, and founders retain their clock-derived age at the selected date. They test a weather window, not the preceding history of a population.

```bash
node scripts/ecology-baseline.js survey
for seed in 20260420 20260421 20260422; do
  for scenario in wet drought winter; do
    for mode in control moisture; do
      node scripts/ecology-baseline.js "$scenario" "$seed" natural "$mode" 512 12 10
    done
  done
  for band in equator polar; do
    for mode in control moisture; do
      node scripts/ecology-baseline.js long "$seed" "$band" "$mode" 320 6 480
    done
  done
  node scripts/ecology-baseline.js spring "$seed" natural moisture 512 12 61
done
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 7
```

Local food is stock in a wrapped square extending 24 cells from each agent, sampled at midnight and noon. It includes dynamic food. The square can contain sources an agent cannot see or reach. Servings consumed, births, and death causes come from the simulated world. The two-year trials start at day one and place every founder on dry, traversable cells within the specified latitude band. A run ends early at extinction. Night sight is sampled at midnight. Tick p95 is timed around the simulation tick. RSS is sampled every 60 ticks and is specific to the benchmark process and host. Snapshot sizes include the full envelope for the primary file. Actual checkpoints and their restored branches are compared for up to 16 ordinary ticks when a refill is pending.

## Paired scenarios

Entries are fixed-delay control → moisture rule. Start days are counted from zero.

| Scenario | Seed | Start day | Rain / heatwave days | Living | Hunger deaths | Servings taken | Local servings per agent |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| wet | 20260420 | 151 | 6 / 1 | 13 → 12 | 6 → 7 | 42 → 37 | 0.41 → 0.35 |
| wet | 20260421 | 71 | 5 / 2 | 6 → 6 | 12 → 12 | 24 → 24 | 0.37 → 0.37 |
| wet | 20260422 | 146 | 6 / 1 | 11 → 12 | 8 → 8 | 35 → 37 | 0.42 → 0.37 |
| drought | 20260420 | 172 | 0 / 4 | 12 → 11 | 7 → 7 | 38 → 37 | 0.38 → 0.36 |
| drought | 20260421 | 171 | 0 / 4 | 13 → 14 | 7 → 6 | 42 → 46 | 0.42 → 0.36 |
| drought | 20260422 | 76 | 0 / 3 | 9 → 10 | 9 → 9 | 32 → 30 | 0.33 → 0.24 |
| winter | 20260420 | 180 | 0 / 2 | 10 → 10 | 9 → 9 | 31 → 32 | 0.4 → 0.39 |
| winter | 20260421 | 180 | 1 / 2 | 11 → 12 | 7 → 7 | 37 → 40 | 0.38 → 0.37 |
| winter | 20260422 | 180 | 2 / 0 | 10 → 8 | 9 → 10 | 34 → 31 | 0.35 → 0.45 |

Across all pairs, hunger deaths were 74 → 75 and servings taken were 315 → 314. In the moisture runs, 83–90% of the agent samples had no food in the local square. The effect on survival was mixed across seeds. The refill rule changes food availability at existing sources and can change whether agents return to them in time.

Observed wet-window refill delays were 476–492 ticks for berries and 446–484 for mushrooms. Drought-window delays were 493–527 for berries and 492–518 for mushrooms. A depletion early in a drought can still use soil moisture retained from preceding rain.

- Wet windows totaled 26 → 27 hunger deaths across 3 seeds.
- Drought windows totaled 23 → 22 hunger deaths across 3 seeds.
- Winter windows totaled 25 → 26 hunger deaths across 3 seeds.

## Comparison with the earlier 61-day runs

| Seed | Milestone 11 living / hunger deaths | First seasonal run living / hunger deaths | Moisture living / hunger deaths |
| --- | ---: | ---: | ---: |
| 20260420 | 15 / 7 | 10 / 10 | 15 / 9 |
| 20260421 | 7 / 9 | 7 / 12 | 11 / 12 |
| 20260422 | 17 / 8 | 8 / 13 | 8 / 9 |

The historical comparison includes the subsequent elevation-warming change and the new moisture rule. Use the paired tests above to isolate the refill rule.

## Two-year food scarcity trials

These paired runs use a 320 × 320 map and six founders. Such small maps have fewer naturally placed food sources. The trial asks whether a small population can persist when locally available food is already scarce. A zero population ends the run immediately.

| Seed | Founder band | Days reached | Living | Births | Hunger deaths |
| --- | --- | ---: | ---: | ---: | ---: |
| 20260420 | equator | 99.4 → 99.4 | 0 → 0 | 0 → 0 | 6 → 6 |
| 20260420 | polar | 180.3 → 480.0 | 0 → 1 | 0 → 0 | 6 → 5 |
| 20260421 | equator | 24.6 → 56.8 | 0 → 0 | 0 → 0 | 6 → 6 |
| 20260421 | polar | 170.4 → 44.7 | 0 → 0 | 0 → 0 | 6 → 6 |
| 20260422 | equator | 480.0 → 480.0 | 1 → 1 | 0 → 0 | 5 → 5 |
| 20260422 | polar | 242.5 → 480.0 | 0 → 1 | 0 → 0 | 6 → 5 |

## Default-world resource check

Seed 20260420 ran 7.0 days with the default 5,120 × 5,120 map and 50 founders. It ended with 50 living agents, 0 hunger deaths, and 149 servings consumed. Tick p95 was 198.39 ms, sampled peak RSS was 346 MiB, and the largest primary snapshot was 1482.1 KiB. This is an offline measurement over a short horizon. HTTP traffic, a reverse proxy, and the production process memory limit were outside this run.

## Release decision

Keep the production balance gate open and defer Phase 2. The paired weather tests show a small mixed survival effect. In the 320-cell scarcity trials, refill changes sometimes extended survival, but every run ended extinct or with one living agent and no births. A lone agent cannot restart reproduction.

The 512-cell runs show a different outlook. All standard runs had births by day 61. Two additional 512-cell cohorts started at the equator and polar belt for seed 20260420. They still had 30 and 28 living agents at their last checkpoints on days 154 and 182, respectively. Those exploratory runs stopped at interim checkpoints. Full two-year data are limited to the smaller scarcity worlds, and the capacity run covered only the first week on the default-size map.

Measure food discovery and access next. Record whether hungry agents lack a nearby source, fail to discover stocked food, cannot reach it, or find it depleted or occupied. Compare a targeted food access change against the same paired seeds and latitude bands. Rerun long survival and capacity measurements on representative maps before adding more species, seasonal yield penalties, cold walking penalties, or humidity effects on agent needs.

The [raw results](seasonal-ecology.json) include the soil and air percentiles, refill delays by food type, local food coverage, and detailed timing and replay measurements. Long runs retain the last and every 30th day of the sampled trajectory.
