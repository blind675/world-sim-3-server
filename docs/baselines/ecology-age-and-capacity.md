# Founder replacement and viewer capacity

These trials extend the [two-year foraging follow-up](food-search-multi-year.md). They use the current survival, climate, and reproduction rules. The two-year trials stopped before the ground bird's 500–700-day lifespan window.

## Founder replacement

Each cohort starts in spring with six newborn founders on dry, walkable cells in the specified latitude band. The founders keep their original assigned lifespans. The simulation runs 780 consecutive days, covering three full years and the following spring. In the table, births, deaths, and the lowest twice-daily population are measured after day 480. Old-age deaths are cumulative across the full trial.

| Map width | Seed | Founder band | Living day 480 | Living day 720 | Living day 780 | Lowest after day 480 | Births after day 480 | Deaths after day 480 | Old-age deaths |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20260422 | polar | 28 | 60 | 60 | 28 | 109 | 77 | 0 (0 founders) |
| 512 | 20260420 | equator | 60 | 60 | 60 | 60 | 57 | 57 | 57 (6 founders) |
| 512 | 20260421 | equator | 60 | 60 | 60 | 60 | 56 | 56 | 14 (0 founders) |
| 512 | 20260422 | polar | 60 | 60 | 60 | 60 | 59 | 59 | 59 (6 founders) |

All four cohorts ended with 60 living descendants and zero founders. In the 512-cell cohorts, 12 founders and 118 descendants died of old age. Each cohort replaced every death after day 480 and had 60 birds at every twice-daily sample over that stretch. In the 320-cell scarcity case, hunger killed all six founders before day 120. The remaining descendants grew from 28 to 60 birds after day 480, with 109 births and 77 hunger deaths. These results cover generational turnover in the tested scenarios. The population cap limits what they establish about carrying capacity.

The benchmark counts each death at the point it occurs and retains founder fates in the report. That keeps cause totals independent of the runtime's rolling limit of 1,000 death records. Each run checked both early checkpoint replay and a second 16-tick replay starting at day 700. The first 480 days reproduced the published two-year sample points.

## Default-size world with viewer traffic

The ordinary engine runs two 21-day windows on the 5,120 × 5,120 map. Each starts with 60 fresh, naturally placed birds and the climate clock set to the first day of summer or winter. These are seasonal capacity probes with a full cohort. The birds and their accumulated state start fresh in each window.

| Window | Calendar days | Living at end | Births / deaths | Tick p95 | Peak backend RSS | Largest daily snapshot pair | HTTP requests |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Summer | 60–81 | 60 | 0 / 0 | 291 ms | 417 MiB | 3.82 MiB | 903 |
| Winter | 180–201 | 60 | 0 / 0 | 245 ms | 417 MiB | 4.07 MiB | 831 |

The real Express app runs on a private loopback listener. A separate process issues two different viewport sizes every five seconds, status polls every five and 20 seconds, and a selected-agent detail poll every three seconds. Both viewers fetch terrain batches at startup and pan to a different area every minute. Startup also exercises health, world metadata, the agent list, object definitions, and statistics. The benchmark includes one wrapped viewport. The runs use the normal six-tick save interval and the default 256-chunk terrain cache. The Linux RSS high-water mark applies to the backend process. Tick p95 includes periodic disk saves.

| Viewer route | Summer p95 | Winter p95 | Paced summer checkpoint p95 |
| --- | ---: | ---: | ---: |
| `/entities/in-view` | 2288 ms (356 requests) | 2206 ms (328 requests) | 765 ms (42 requests) |
| `/simulation/status` | 2114 ms (221 requests) | 1998 ms (203 requests) | 708 ms (25 requests) |
| `/agents/:id` | 2108 ms (291 requests) | 1592 ms (267 requests) | 27 ms (33 requests) |
| `/world/chunks` | 6904 ms (30 requests) | 4649 ms (28 requests) | 919 ms (4 requests) |

Both 60-bird worlds completed all 7,560 ticks with zero births and deaths. There were 1,734 HTTP requests with zero failures during the stress runs. Both memory peaks rounded to 417 MiB, leaving roughly 95 MiB below the 512 MiB target. The largest sampled primary and backup pair was 4.07 MiB. Atomic writes briefly need additional space.

The summer and winter stress runs advance ticks back to back, yielding for HTTP between ticks. The separate paced probe restores a copy of the summer day-79.4 checkpoint and allows 20 seconds between ticks for five ticks. It provides a small latency sample with the ordinary pacing. These loopback figures cover server work. Live network and proxy latency, rendering, Railway volume performance, and a continuously aged full-size world remain separate deployment checks.

## Reproduce

From the checkout containing these benchmark scripts, run the ordinary engine:

```bash
node scripts/viewer-capacity-baseline.js summer 21
node scripts/viewer-capacity-baseline.js winter 21
```

For the paced probe, copy a compatible test snapshot from the runner's temporary `viewer-capacity-*` directory before the long run exits, then pass that copy to `node scripts/viewer-capacity-baseline.js paced /path/to/copy.json`. The paced runner writes to its own temporary directory.

For the age runs, apply [the offline benchmark patch](ecology-offline-acceleration.patch) with `git apply --unidiff-zero /absolute/path/to/ecology-offline-acceleration.patch` in a separate checkout with dependencies. The patch changes caching and how path searches look up occupied cells. The [previous report](food-search-multi-year.md) describes the comparisons against the ordinary engine. Use the resulting benchmarks to assess population dynamics. The full-size timing and RSS measurements above come from a separate run of the ordinary engine.

```bash
node scripts/ecology-baseline.js long 20260422 polar moisture 320 6 780 --food-diagnostics
node scripts/ecology-baseline.js long 20260420 equator moisture 512 6 780 --food-diagnostics
node scripts/ecology-baseline.js long 20260421 equator moisture 512 6 780 --food-diagnostics
node scripts/ecology-baseline.js long 20260422 polar moisture 512 6 780 --food-diagnostics
```

All 80 backend tests passed. The [raw results](ecology-age-and-capacity.json) include founder fates, snapshots and memory by day for the capacity runs, and the viewer request counts by route.
