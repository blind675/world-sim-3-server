# Seasons, latitude, plants, and genetics

**Status:** Phase 1 has seasonal climate, local humidity, and moisture-driven regrowth for the first three food definitions on `staging`. The [seasonal ecology report](baselines/seasonal-ecology.md) records the measurements and release gate. The [roadmap](SIMULATION_ROADMAP.md) tracks releases.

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

- **Implemented.** Local air humidity responds to weather, temperature, and nearby water. Soil moisture rises during rain and gradually dries in heat. It reconstructs the previous 14 days of seeded weather at the current location, so the saved clock is sufficient to recover the same readings after a restart.
- The [climate model](CLIMATE_MODEL.md#humidity) describes the sampling rules and read-only agent and tile fields. Web shows both inspectors. Mobile shows the readings in the agent inspector.
- The [moisture survey](baselines/seasonal-ecology.md#moisture-survey) measures near-water and inland readings in all four seasons. A soil moisture layer can help compare regions later. Add plant uptake if rainfall and drying alone leave a gap in measured behavior.

### Step 3. Seasonal plants and food

- **Implemented.** Red berry bushes, blueberry bushes, and forest mushroom patches use soil moisture at depletion to set their next refill date. The [climate model](CLIMATE_MODEL.md#humidity) documents the caps. Refill still restores full stock, including in winter. Positions, IDs, and previously saved due dates carry forward.
- After checking survival, consider an optional `lifeForm` field alongside use category. Berry bushes are plants used as food, mushrooms are fungi used as food, and fallen wood is nonliving material. Use it when adding climate rules to more definitions.
- Consider separate bounded seasonal rules for fruiting or yield once the first regrowth effects are measured. Keep winter food available and preserve seeded positions and IDs.
- Regrowth and dynamic offspring must advance from simulation ticks and saved sparse timers/overrides. Avoid scanning every cell or serializing the whole world. Pin the changed object-catalogue schema and migrate the exact deployed catalogue without resetting live stock or timers.
- The existing read-only object details show current stock and time remaining on the adjusted refill timer.

### Step 4. Agent thermal response

- Add a bounded cold walking penalty, initially no more than about 10–15%, and make path timing/interpolation match the server. Keep cold's existing hunger cost and heat's existing thirst cost. Consider a separate small cold-related thirst cost only after measuring the combined effects.
- Add genetic cold/heat tolerance only in Phase 2. Until then all agents use the same thermal rules. Prevent stacked winter darkness, slow travel, food scarcity, and metabolism from making extinction automatic.
- Revisit air humidity and heat stress after the food balance runs. A small humidity modifier to heat-related thirst can share the existing cap if the measurements support it.

### Step 5. Balance and release gate

- The [seasonal ecology report](baselines/seasonal-ecology.md) compares matched wet, drought, and winter runs and records the two-year food scarcity trials. Some populations still fail to recover from hunger deaths.
- The [food diagnostics](baselines/food-diagnostics.md) identify scarce nearby food and repeated targeting of empty sources. Agents now remember observed depletion and search elsewhere. The [matched food retry runs](baselines/food-retry.md) measure that change. The [food search comparison](baselines/food-search.md) measures guided exploration and diverting to stocked food seen along the way. Repeat balance checks on representative maps before extending the food rules or adding cold travel penalties.
- The [longer food-search trials](baselines/food-search-long-trials.md) found fewer hunger deaths in all three matched 30-day scenarios. The foraging population sustained births over a full year on a sparse 320 × 320 map, and the 512 × 512 polar cohort reached the population cap after winter. The default map kept its 50 founders for 14 days.
- The [two-year follow-up](baselines/food-search-multi-year.md) tested three seeds and included both equatorial and polar starting locations. All six cohorts survived 480 days. The three 512-cell cohorts ended at the 60-bird cap, and the 320-cell cohorts finished with 28–60 birds. The default map reached 60 birds by day 35, with a peak sampled RSS of 450 MiB and a 2.22 MiB primary snapshot. Every checkpoint replay matched for 16 ticks.
- The [founder replacement and viewer capacity trials](baselines/ecology-age-and-capacity.md) followed four cohorts to day 780. All finished at 60 birds, and the 512-cell cohorts replaced every loss after day 480, including 130 old-age deaths. The default-size summer and winter HTTP probes peaked at 417 MiB, with up to 4.07 MiB across the sampled snapshot pair.
- Use the measured population baseline for the first Phase 2 genome work on `staging`. Watch long-running memory and volume growth under real Railway traffic before treating 512 MiB as a production capacity guarantee. Back up the Railway snapshot volume before a `main` release. Release backend before dependent web/mobile viewers.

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
