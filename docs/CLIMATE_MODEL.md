# Temperature and weather

Milestone 7 added the deterministic daily climate model. The first step of [seasonal ecology](SEASONS_AND_GENETICS_PLAN.md) adds a 240-day year and latitude cooling. Climate uses the saved tick, world seed, terrain height, and vertical position. No weather timer, random-generator stream, or temperature grid is stored in memory or in snapshots.

At the equatorial centre on the first spring day, sea-level air temperature is 17°C at midnight and about 27°C at midday, following a smooth daily curve centered on 22°C. A smooth annual wave adds up to 5°C in early summer and subtracts up to 5°C in early winter. The joined top/bottom map edges are up to 6°C cooler than the centre; they form one connected cold band because the world wraps vertically. Higher terrain warms by 0.08°C per metre above sea level. This is a deliberate game rule, rather than a real-world atmospheric lapse rate. The current day's weather adds an offset:

| Weather | Seeded share of days | Temperature change | Vision |
| --- | ---: | ---: | ---: |
| Clear | 50% | 0°C | unchanged |
| Rain | 25% | −2°C | 15% shorter range |
| Heatwave | 13% | +5°C | unchanged |
| Cold front | 12% | −5°C | unchanged |

One weather type applies to the whole world for one simulated day. The type is selected by a fixed hash of seed and day number, so it remains the same after a restart and does not consume simulation PRNG draws. Rain changes air temperature, sight, and soil moisture. Seasons change temperature and daylight. Weather and seasonal temperature can affect food refill through soil moisture.

Below 15°C, cold raises hunger gain by 1.5% per degree, capped at 20%. Above 28°C, heat raises thirst gain by 2.5% per degree, also capped at 20%. Ordinary temperatures leave baseline metabolism unchanged. Temperature does not directly kill an agent. Survival decisions use the temperature-adjusted rates when comparing urgent hunger and thirst deadlines. Agents still rest according to the daily rhythm and can seek terrain water on any day.

`GET /api/simulation/status` exposes the weather type, season/year/day, and a representative **equatorial sea-level** temperature. Agent summaries and details expose local `temperatureC` based on latitude and terrain height. These fields are read-only and additive. Web and mobile display season and local temperature; both maps dim terrain at night while leaving objects and controls visible.

The viewers show the equatorial reading beside the map. They use the latitude cooling and elevation warming coefficients from `GET /api/world/meta` and the existing elevation data to tint dry terrain. A pale frost tint starts below 3°C and strengthens below freezing. An amber tint starts above 28°C. Water and the water depth layer retain their usual colours. These are visual cues for air temperature. Water stays liquid and terrain movement costs follow the existing rules. The metadata also includes a deprecated negative `elevationCoolingCPerMetre` value to keep older viewers aligned until they update.

New snapshots pin `climateModelVersion: 3`. Versions 1 and 2, and earlier unmarked snapshots, load without resetting the world because climate has no mutable state; their next save adds version 3. The usual world configuration and catalogue hashes must still match. Unknown versions fail restoration clearly. Elevation warming changes future temperatures and survival, so compare survival before a `main` release. No new deployment variable or volume is needed. The [milestone 7 baseline](baselines/survival-m7.md) preserves the earlier climate behavior.

## Humidity

Local air relative humidity is an estimated percentage. Clear, rainy, heatwave, and cold-front days start from different humidity levels. Air becomes relatively drier as local temperature rises. Nearby water adds humidity based on eight surrounding elevation samples at 8 and 24 cells, plus the local elevation. The water contribution fades near the shoreline and samples wrap across both map edges.

Soil moisture runs on a 0–100 scale for land. It is an index of wetness for this simulation. The model derives each day's soil moisture from the previous 14 days of seeded weather at that location. Rain adds moisture and warmth dries it faster, with additional drying during a heatwave. Ground near water holds more moisture. The model interpolates through the current day for gradual wetting and drying. It adds no snapshot fields and runs on inspection or when an eligible food source is depleted.

The read-only `GET /api/world/cell` and `GET /api/agents/:id` endpoints include integer `airHumidityPct` and `soilMoisturePct` fields. Submerged tiles return `null` for soil moisture. Web displays both readings in agent and tile details, and mobile displays them in agent details.

When the last serving is taken from a red berry bush, blueberry bush, or forest mushroom patch, the simulation samples local soil moisture and schedules a refill. Soil moisture 45 keeps the base delay. At 15 or below, berries take up to 8% longer and mushrooms up to 12% longer. At 75 or above, berries refill up to 5% sooner and mushrooms up to 12% sooner. Values between those points scale linearly. With the default 500 ticks, berries refill in 475–540 ticks and mushrooms in 440–560 ticks. The source still returns to full stock and attempts the existing spread event at refill. A dynamic mushroom that expires or is eaten follows its existing one-serving lifecycle.

The refill tick is already saved in snapshots. Pending timers keep their saved due dates, and later weather affects only future depletions. This rule needs no additional snapshot fields or object catalogue migration. The existing food detail endpoint reports the adjusted countdown. See the [seasonal plan](SEASONS_AND_GENETICS_PLAN.md).
