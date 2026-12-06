# Seasonal calendar and latitude: first comparison

This [raw report](season-step1-61d.json) measures Phase 1, step 1 of the [seasons and genetics plan](../SEASONS_AND_GENETICS_PLAN.md) against the [milestone 11 inventory run](population-m11.md). It uses the same three seeds, 12 founders, 512 × 512 wrapping world, and 21,960 ordinary ticks (61 simulated days):

```bash
npm run baseline:population -- --ticks 21960 --width 512 --height 512 --output docs/baselines/season-step1-61d.json
```

| Seed | M11 alive / births / hunger deaths | Seasonal step 1 alive / births / hunger deaths | Day 31 alive | Food servings consumed |
| --- | ---: | ---: | ---: | ---: |
| 20260420 | 15 / 10 / 7 | 10 / 8 / 10 | 5 | 178 |
| 20260421 | 7 / 4 / 9 | 7 / 7 / 12 | 7 | 190 |
| 20260422 | 17 / 13 / 8 | 8 / 9 / 13 | 8 | 167 |

All three seeds retained living agents at day 61, but hunger deaths increased in each seed and two had fewer survivors than milestone 11. No thirst or old-age death occurred in this horizon. The run demonstrates a real balance effect from new temperature/daylight geography; it does not prove that the population remains stable. Food growth rules have **not** changed yet, so the serving totals also reflect changed travel, births, and survival rather than a seasonal yield mechanic.

| Seed | M11 / step 1 travel cells | M11 / step 1 tick p95 | Step 1 peak sampled RSS | Step 1 final snapshot pair |
| --- | ---: | ---: | ---: | ---: |
| 20260420 | 1,308,190 / 1,067,360 | 29.04 / 23.11 ms | 226 MiB | 171 KiB |
| 20260421 | 822,496 / 1,063,141 | 20.89 / 23.21 ms | 329 MiB | 124 KiB |
| 20260422 | 1,432,764 / 1,056,806 | 31.73 / 23.54 ms | 334 MiB | 142 KiB |

The largest sampled RSS left about 178 MiB under a 512 MiB target in this **reduced** world. The three seeds ran sequentially in one Node process, and local build/browser checks overlapped some of this run; tick timing and RSS are capacity observations, not a clean speed comparison. Snapshot files remain small because temperature and season derive from the tick and position rather than a saved world grid.

This 61-day run covers spring and only the beginning of summer. It does **not** exercise winter food scarcity, winter day length, multi-year population balance, the default 5,120-cell world with 50 founders, or live Railway resource usage. Phase 1's balance gate requires multi-seed runs through at least two 240-day years, including polar and equatorial starts, after plant production and agent thermal effects are added. Keep this first step on `staging` until those risks are measured for release.

Automated checks passed: 67 backend tests, web lint/build and nine web tests, mobile typecheck and four tests, plus iOS/Android Expo exports. A local Chromium check at 1,280 px and 390 px found the season display, loaded night map on mobile width, readable controls and objects, and no horizontal overflow. A native device or simulator was not available to inspect the new Skia night tint directly.
