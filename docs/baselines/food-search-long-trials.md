# Longer trials of food search

These offline runs use the foraging rule at `4ea20d9`. Hungry birds can head toward a coarse cue from a nearby food patch and divert to stocked food they see. The trials record whether the shorter [food-search results](food-search.md) hold over longer weather windows.

## Matched 30-day trials

Each pair uses a 512 × 512 map, 12 founders, and identical weather and starting positions. Wet and drought conditions come from the rainiest and driest 30-day windows available for their seeds. The winter run starts on calendar day 180, counting from zero. The controls use the food retry behavior from `87bbce1` with the deterministic cluster ID fix backported for the replay check. Founders start these weather windows with fresh needs and age derived from the scenario clock.

| Scenario | Seed | Start band | Start day | Rain / heatwave days | Days reached | Living | Births | Hunger deaths | Other deaths | Servings taken |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Wet | 20260420 | equator | 130 | 12 / 6 | 30 → 30 | 12 → 32 | 11 → 20 | 11 → 0 | 0 → 0 | 119 → 294 |
| Drought | 20260421 | equator | 167 | 1 / 5 | 30 → 30 | 10 → 24 | 12 → 19 | 14 → 7 | 0 → 0 | 117 → 248 |
| Winter | 20260422 | polar | 180 | 7 / 5 | 30 → 30 | 13 → 34 | 11 → 23 | 10 → 1 | 0 → 0 | 139 → 306 |

Across the three pairs, hunger deaths were 35 → 8 and servings taken were 375 → 848. Hunger deaths per 100 bird-days were approximately 3.1 → 0.4. Bird-days are estimated from the population sampled twice a day. More living birds can consume more food.

## Extended runs

| Trial | Map | Founders | Days reached / planned | Living | Births | Hunger deaths | Other deaths | Observations with no local stock |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Polar winter into spring | 512 × 512 | 12 | 61 / 61 | 60 | 49 | 1 | 0 | 83.0% |
| Default world from spring day one | 5,120 × 5,120 | 50 | 14 / 14 | 50 | 0 | 0 | 0 | 20.9% |
| Small polar food scarcity from day one | 320 × 320 | 6 | 240 / 240 | 17 | 63 | 52 | 0 | 91.4% |

The 61-day polar run continues the matched winter setup for the entire winter and the first day of spring. Its first 30 days matched the shorter foraging run. The default-size run starts from a fresh world and uses the ordinary reporting probes. The small-map run uses a naturally sparse map for the annual stress check. The local-stock measure samples the area extending 24 cells from each bird at midnight and noon.

The annual scarcity control used the same six founders and start positions. It reached 116.5 days with 0 living birds, 7 births, and 13 hunger deaths. Hunger deaths per 100 bird-days were approximately 4.2 → 1.6. Early extinction shortens the time during which deaths can occur.

| Trial | Tick p95 | Peak sampled RSS | Largest primary snapshot | Replay after restore |
| --- | ---: | ---: | ---: | ---: |
| Polar winter into spring | 110 ms | 345 MiB | 565 KiB | 16 ticks |
| Default world from spring day one | 256 ms | 381 MiB | 1,629 KiB | 16 ticks |
| Small polar food scarcity from day one | 24 ms | 334 MiB | 174 KiB | 16 ticks |

All ten trials matched their live simulation for 16 ticks after restoring a saved checkpoint. Tick timing measures simulation work in the offline benchmark on a shared host. Peak memory includes any diagnostics and the temporary replay world. The server target is 512 MiB. Snapshot size includes one primary file. The volume also holds the previous backup.

## The small polar cohort across seasons

| End of season | Simulated day | Living | Cumulative births | Cumulative deaths |
| --- | ---: | ---: | ---: | ---: |
| Spring | 60 | 12 | 8 | 2 |
| Summer | 120 | 17 | 25 | 14 |
| Autumn | 180 | 15 | 40 | 31 |
| Winter | 240 | 17 | 63 | 52 |

## What remains

The matched weather windows and annual scarcity run support keeping the foraging rule. The small-map annual run sustained births through winter and still lost many birds to hunger. The default map kept its founders for two weeks within the measured memory target. Run multi-year trials across several seeds and both latitude bands on representative maps to check population replacement and longer storage and memory growth before the next release or genetics decision.

## Reproduce the trials

Run these commands at `4ea20d9` for the foraging results. For the matched controls, run the three 30-day commands and the annual scarcity command from a separate checkout of `87bbce1` after copying `src/world/memory.js` from `4ea20d9`. The control keeps the earlier food-search behavior while using the same restart-safe cluster IDs.

```bash
node scripts/ecology-baseline.js wet 20260420 equator moisture 512 12 30 --food-diagnostics
node scripts/ecology-baseline.js drought 20260421 equator moisture 512 12 30 --food-diagnostics
node scripts/ecology-baseline.js winter 20260422 polar moisture 512 12 30 --food-diagnostics
node scripts/ecology-baseline.js winter 20260422 polar moisture 512 12 61 --food-diagnostics
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 14
node scripts/ecology-baseline.js long 20260421 polar moisture 320 6 240 --food-diagnostics
```

The [raw results](food-search-long-trials.json) retain diagnostics by season and the population history at weekly checkpoints, as well as the first and last samples and season boundaries.
