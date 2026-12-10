# Two-year food-search and population trials

The six ecology runs extend the [longer food-search trials](food-search-long-trials.md) to two 240-day years. Each starts on spring day one with six founders on dry, walkable ground within the specified latitude band. The weather, terrain, and population RNGs use the fixed seed. The 320-cell maps are food-scarcity stress cases. The 512-cell group uses a larger map with the same founder count. A separate 35-day run uses the default map dimensions, seed, and 50 naturally placed founders to measure offline capacity past the first possible mating age.

## Population and food

| Map width | Seed | Founder band | Days reached | Living at day 240 | Living at end | Total births | Total deaths by cause | Year two births / deaths | Year two lowest sampled population | Observations with no local stock |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| 320 | 20260420 | equator | 480 | 31 | 60 | 352 | 298 hunger | 231 / 202 | 27 | 81.8% |
| 320 | 20260421 | polar | 480 | 17 | 39 | 204 | 171 hunger | 141 / 119 | 15 | 85.7% |
| 320 | 20260422 | polar | 480 | 10 | 28 | 121 | 99 hunger | 82 / 64 | 7 | 83.1% |
| 512 | 20260420 | equator | 480 | 60 | 60 | 54 | 0 | 0 / 0 | 60 | 76.0% |
| 512 | 20260421 | equator | 480 | 60 | 60 | 150 | 96 hunger | 46 / 46 | 60 | 74.6% |
| 512 | 20260422 | polar | 480 | 60 | 60 | 54 | 0 | 0 / 0 | 60 | 75.8% |

Local stock is summed within a wrapped square extending 24 cells from each bird at midnight and noon. Those stocks can include food that is out of sight, obstructed, or difficult to reach before the bird needs it. Founders begin in the indicated band and are free to move across the map. Seeds and starting bands are sampled across the suite, so the results cannot isolate the effect of starting latitude on survival.

| Map width | Seed | Founder band | Day 60 | 120 | 180 | 240 | 300 | 360 | 420 | 480 |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20260420 | equator | 10 | 25 | 31 | 31 | 39 | 51 | 51 | 60 |
| 320 | 20260421 | polar | 12 | 17 | 15 | 17 | 22 | 21 | 31 | 39 |
| 320 | 20260422 | polar | 6 | 9 | 8 | 10 | 9 | 8 | 20 | 28 |
| 512 | 20260420 | equator | 11 | 46 | 60 | 60 | 60 | 60 | 60 | 60 |
| 512 | 20260421 | equator | 14 | 50 | 60 | 60 | 60 | 60 | 60 | 60 |
| 512 | 20260422 | polar | 15 | 60 | 60 | 60 | 60 | 60 | 60 | 60 |

All three 512-cell cohorts reached day 480 at the 60-bird population cap. Seed 20260421 replaced 46 hunger deaths with 46 births during year two. The other two cohorts reached the cap during year one and recorded no deaths during the trial. A cap limits what this experiment can establish about how many birds a map can support. Founders have a minimum lifespan of 500 days, so the 480-day horizon covers hunger-driven turnover and leaves old-age replacement for a separate trial.

All three 320-cell cohorts recorded more births than deaths in year two. They finished with 28–60 birds, and the smallest population sampled during year two was seven. Hunger caused all 568 deaths in these three trials. The earlier seasonal ecology runs using the same seeds and starting bands finished with zero, zero, and one living bird with moisture regrowth enabled. Several food-search rules changed between the reports. [Earlier scarcity trials](seasonal-ecology.md#two-year-food-scarcity-trials)

## Capacity and restart replay

| Map width | Seed | Founder band | Engine | Tick p95 | Peak sampled RSS | Largest primary snapshot | Replay after restore |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: |
| 320 | 20260420 | equator | offline patch | 2 ms | 289 MiB | 624 KiB | 16 |
| 320 | 20260421 | polar | ordinary | 25 ms | 352 MiB | 432 KiB | 16 |
| 320 | 20260422 | polar | ordinary | 22 ms | 348 MiB | 283 KiB | 16 |
| 512 | 20260420 | equator | offline patch | 10 ms | 438 MiB | 677 KiB | 16 |
| 512 | 20260421 | equator | offline patch | 12 ms | 469 MiB | 654 KiB | 16 |
| 512 | 20260422 | polar | offline patch | 10 ms | 453 MiB | 650 KiB | 16 |
| 5120 | 20260420 | natural | ordinary | 281 ms | 450 MiB | 2,275 KiB | 16 |

The ordinary 5,120 × 5,120 world grew from 50 founders to 60 birds by day 34, with 10 births and zero deaths by day 35. Its peak sampled RSS of 450 MiB left 62 MiB below the 512 MiB target. Its largest primary snapshot was 2.22 MiB, so primary and backup together would be at most about 4.45 MiB at the measured sizes. This run covers spring through day 35. It leaves sustained peak memory, disk growth over later seasons, and HTTP load on the production instance open.

Every trial matched the live world for all 16 replay ticks after restoring a saved checkpoint with food regrowth pending.

Tick p95 times only simulation work in a shared offline runner. RSS is sampled every 60 ticks and includes diagnostics where enabled and a temporary second world during replay. Primary snapshot size includes the envelope. A persistent volume holds the primary and previous backup, with extra space needed briefly when writing a new snapshot. The rows marked offline patch use the benchmark-only acceleration below. Their timing and RSS describe that runner.

## Reproduce the trials

Use backend commit `101c539` with the default simulation settings and dependencies installed. These commands exercise the ordinary engine.

```bash
node scripts/ecology-baseline.js long 20260421 polar moisture 320 6 480 --food-diagnostics
node scripts/ecology-baseline.js long 20260422 polar moisture 320 6 480 --food-diagnostics
node scripts/ecology-baseline.js production 20260420 natural moisture 5120 50 35
```

For the remaining runs, apply [the offline benchmark patch](ecology-offline-acceleration.patch) with `git apply --unidiff-zero /absolute/path/to/ecology-offline-acceleration.patch` in a separate checkout of the same commit. It keeps generated terrain cells in a dense cache and builds a temporary set of occupied cells for each path search. No server starts during any run.

```bash
node scripts/ecology-baseline.js long 20260420 equator moisture 320 6 480 --food-diagnostics
node scripts/ecology-baseline.js long 20260420 equator moisture 512 6 480 --food-diagnostics
node scripts/ecology-baseline.js long 20260421 equator moisture 512 6 480 --food-diagnostics
node scripts/ecology-baseline.js long 20260422 polar moisture 512 6 480 --food-diagnostics
```

The accelerated and ordinary engines produced identical full saved state at startup and every 30 ticks for a 1,080-tick winter run with 12 naturally placed founders (seed 20260420). Five births occurred. They also matched for 120 consecutive ticks after loading the same second-year checkpoint with 60 birds, 131 prior births, and 77 prior deaths (seed 20260421). The two versions also matched all 28 twice-daily population, food, and moisture observations in each of two 14-day runs, a polar winter (seed 20260422) and an equatorial spring (seed 20260421). For the 320-cell equatorial run (seed 20260420), both versions independently reached day 308 with identical snapshot state after excluding the randomly assigned world ID. The unmodified 320-cell seed 20260421 polar run also matched all 480 half-day observations in its previously published first year. The ordinary default-map run also reproduced the previous 28 half-day observations through day 14. The backend test suite passed all 80 tests.

The [raw results](food-search-multi-year.json) contain food diagnoses, servings and refill times, travel, mean temperature and night vision, capacity measurements, and population samples every 14 days and at season boundaries. The [follow-up](ecology-age-and-capacity.md) tracks survival through day 780 and measures capacity with viewer requests. The [seasonal ecology plan](../SEASONS_AND_GENETICS_PLAN.md) tracks how these results inform the genetics work.
