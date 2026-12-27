### Added
- **Recognising a split with AI: the part behind the screens.** The edge function `split-fitven`, its limits and cost, the check of its answer, and the fallback to the app's own guess. No screen uses it yet, and it is not deployed. See `docs/AI-SPLIT.md`.
- **Heavy and light days can be told apart,** from weights that alternate, in one shared file (`src/Utils/heavyLight.js`). Not shown anywhere yet.

### Changed
- **The app reads your split out of your training better.** Two workouts with different names are no longer put together because they have the same exercises, "Day 1" and "Day 2" can be two sessions, unnamed workouts with varying accessories are recognised more often, and a split you have replaced goes away.
