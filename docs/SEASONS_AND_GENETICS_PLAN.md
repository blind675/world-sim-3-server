# Seasons, latitude, plants, and genetics

**Status:** Phase 1, step 1 is implemented and its automated and local web checks pass on `staging`; native visual interaction remains unverified. Its [61-day comparison](baselines/season-step1-61d.md) shows increased hunger deaths, so longer balance work remains before a production release. The remaining steps and all of Phase 2 are plans, not current simulation behavior. The [roadmap](SIMULATION_ROADMAP.md) tracks releases. Backend state remains authoritative; web and mobile are read-only viewers.

## Starting point and world shape

The world already has a 360-tick day, a day/night cycle, shorter night vision, daytime temperature variation, elevation warming, daily seeded weather, and bounded cold-hunger and heat-thirst costs. Web terrain dims at night. Food sources have stock, regrowth, and sparse perishable mushroom offspring. There were no seasons, latitude temperature, or mobile map dimming before step 1.

The map wraps vertically and horizontally. The two vertical edges touch, so they cannot be distinct geographic poles. Keep the existing toroidal world: the middle is an equatorial warm belt and the joined top/bottom edges form one cold polar belt. Temperature must be continuous across that seam. Separate north and south poles with opposing seasons would require a later world-topology project, not a climate parameter.

## Phase 1 — seasonal ecology

### Step 1. Calendar, light, and latitude climate

- Use four 60-day seasons and a 240-day year, derived from the durable tick. Spring begins at day 1. At the default 20-second production tick, a simulated day lasts two real hours and each season about five real days. Tick pacing can change without altering simulated time.
- Shift mean air temperature smoothly by ±5°C over a year. Retain the existing daily ±5°C swing and seeded daily weather. Higher terrain warms by 0.08°C per metre above sea level as a deliberate world rule. Apply a smooth 0–6°C cooling from the equatorial centre to the joined polar edges. No full temperature grid, weather timer, or new climate PRNG state is needed.
- Vary daylight smoothly from about ten hours in winter to fourteen in summer. Use the same light value for agent vision and viewer dimming. Keep the night tint below objects, routes, agents, and controls, with a capped opacity so the map remains usable.
- Expose year, season, day of season, and day of year through the read-only status endpoint. Show season in both viewers; add mobile map dimming. Report the status temperature as equatorial sea-level air and agent temperature at each agent's actual latitude and elevation.
- Accept exact climate-model versions 1 and 2 snapshots under version 3 because these derived climate changes add no mutable state. Continue saving version 3; reject unknown versions. Test seam continuity, boundaries, day length, API values, snapshot replay, and older-snapshot restoration.

**Scope boundary:** This step does not change food stock/regrowth rules, cold walking speed, thirst in cold weather, object placement, or genetics. Climate already affects hunger below 15°C and thirst above 28°C, so survival must still be measured before a production release.

### Step 2. Air humidity and soil moisture

- Start with air relative humidity (0–100%) derived from seeded daily weather, local temperature, latitude, and proximity to water. Make the field smooth across chunk and world seams. Report it as a local percentage in agent/tile details and the read-only API. Avoid a new full-world mutable air grid.
- Soil moisture is different: rain should wet soil, while sunny heat and plant uptake gradually dry it. Track a coarse, bounded, persistent moisture value for active land patches or resource locations; avoid one saved value per world cell. Derive inactive patch moisture from deterministic weather history or a stable baseline, so visiting a chunk does not change it. Specify update cadence and snapshot migration before implementation.
- First use soil moisture to change fruiting and regrowth for a small set of plants. Protect a minimum food supply and measure winter/drought survival before letting humidity change agent metabolism. Air humidity could later reduce heat-driven thirst in damp weather and increase it in dry heat, within the existing bounded survival budget.
- Optionally tint damp soil or add light dry-ground cues. Keep snow/frost temperature-driven and water/agents/paths readable. Test drought and rain recovery, wrapping continuity, exact replay after restore, snapshot size, and tick cost.

### Step 3. Seasonal plants and food

- Add an optional biological `lifeForm` such as `plant`, `fungus`, or `none` alongside the existing use category (`food`, `material`, etc.). A berry bush is plant+food, a tree or reed plant+material, a mushroom fungus+food, and fallen wood nonliving material. Do not recast mushrooms as plants or treat every material as living.
- Give living definitions bounded climate/season rules for fruiting, yield, and regrowth. Start with berry bushes and mushrooms. Keep some winter food available while measuring scarcity, rather than shutting all food off. Seeded static positions and IDs remain stable across seasons; viewing a chunk must not advance growth.
- Regrowth and dynamic offspring must advance from simulation ticks and saved sparse timers/overrides. Avoid scanning every cell or serializing the whole world. Pin the changed object-catalogue schema and migrate the exact deployed catalogue without resetting live stock or timers.
- Expose current availability in read-only object details. Visual changes such as leaf colour or snow are optional and must not hide resource state.

### Step 4. Agent thermal response

- Add a bounded cold walking penalty, initially no more than about 10–15%, and make path timing/interpolation match the server. Keep cold's existing hunger cost and heat's existing thirst cost. Consider a separate small cold-related thirst cost only after measuring the combined effects.
- Add genetic cold/heat tolerance only in Phase 2. Until then all agents use the same thermal rules. Prevent stacked winter darkness, slow travel, food scarcity, and metabolism from making extinction automatic.

### Step 5. Balance and release gate

- Compare the existing fixed seeds with milestone 11 for near-term behavior. Run at least two 240-day years across several seeds and both equatorial and polar starting locations. Track food stock, births, death causes, travel, night vision, temperature exposure, extinction, tick p95, RSS, snapshot size, and replay.
- Check the 512 MiB single-instance target and persistent-volume growth. Back up the Railway snapshot volume before a `main` release. Release backend before dependent web/mobile viewers; ordinary work stays on `staging`.

## Phase 2 — versioned genome and evolution

The current offspring takes the midpoint of each parent's numeric trait plus a bounded random change; circadian preference comes from one parent and sex is separately seeded. That is inheritance, but there is no stored genome, chromosome crossover, or explicit chance of mutation. Phase 2 adds those rules after Phase 1's ecology is stable enough to measure selection.

| # | Candidate locus | Current status | Proposed effect |
| ---: | --- | --- | --- |
| 1 | Sight distance | Inherited `visionRange` | Maximum visual radius |
| 2 | Vision cone | New | Field-of-view width |
| 3 | Night vision | New | Vision retained in darkness |
| 4 | Memory capacity | Inherited `memoryCapacity` | Stored observations |
| 5 | Memory retention | Inherited `memoryDecayRate` | Rate of forgetting |
| 6 | Walking speed | Inherited `moveSpeed` | Cells traversed per movement segment |
| 7 | Movement efficiency | New | Energy/fatigue cost of travel |
| 8 | Body size | New | Tradeoff among food need, pace, and thermal comfort |
| 9 | Hunger rate | New | Basal hunger gain |
| 10 | Thirst rate | New | Basal thirst gain |
| 11 | Digestive efficiency | New | Benefit of a completed meal |
| 12 | Cold tolerance | New | Cold hunger and walking penalties |
| 13 | Heat tolerance | New | Heat thirst penalty |
| 14 | Fatigue rate | New | Tiredness gain |
| 15 | Sleep recovery | New | Tiredness relief while resting |
| 16 | Daily rhythm | Inherited `circadianType` | Preferred active/sleep period |
| 17 | Exploration drive | New | Preference for new versus known areas |
| 18 | Fertility | New | Bounded chance of birth when a pair is eligible |
| 19 | Plumage colour | New | Visible inherited appearance, initially cosmetic |
| 20 | Lifespan tendency | Inherited `lifespanDays` | Individual age limit |

An agent's age, current hunger/thirst/tiredness, injury, position, inventory, memories, paths, learned skills, and actions are changing state, not genes. A gene may influence their rates or limits. Sex and parent IDs are separate from the first twenty loci.

### Genome design and migration

- Define a versioned, bounded, checked-in genome schema with stable locus IDs, allele ranges, dominance/combination rules, and per-locus mutation ranges. Store two alleles per locus in each agent's snapshot. A readable DNA-like string can be derived for the UI; do not make a packed string the sole durable representation.
- At birth, inherit one allele per locus from each parent. If linkage/chromosomes are useful, define deterministic crossover points; otherwise independent assortment is a simpler first release. Apply an explicit small mutation probability, capped at one or two loci per offspring. Use the saved reproduction PRNG so restart replay is exact.
- Derive the expressed phenotype from genotype, age, condition, and environment. Preserve the current trait values when migrating existing agents by assigning alleles that express the same phenotype. Version and pin the genome rules; reject incompatible schemas instead of silently resetting the world.
- Introduce loci in measured groups. Start with the six existing traits, then temperature and metabolic genes, then cognition/behavior, appearance, and fertility. Make advantageous traits carry a cost or limit. In particular, fix or document whole-cell movement rounding before using tiny speed mutations as evidence of selection.
- Test allele inheritance, mutation rate/bounds, lineage, deterministic replay, migration, visual details, and multi-generation population outcomes. Track diversity and trait distributions alongside survival and reproduction; a changing trait distribution is evidence of selection only if it persists beyond random drift across multiple seeds.
