# Testing

```sh
npm run typecheck
npm run lint
npm run format:check
npm test               # unit and integration tests
npm run test:e2e       # builds, then drives the production build in Chromium
```

On Windows the browser tests use the installed Microsoft Edge. Elsewhere they need Chromium once:
`npx playwright install chromium`.

## Qualifying a laptop

```sh
npm run qualify
```

This runs every check above, then opens a visible, maximised window. It records the graphics card and frame rate, runs
Corridor Breach at 0.30, 0.60 and 1.40 m, scrubs the timeline, compares runs and photographs all seven stages at the
laptop's own size. Do not touch the mouse meanwhile. The evidence is written to `qualification/`, which Git ignores.

Two things need a person: switch Wi-Fi off and repeat a run, and drag a part in the 3D view with the laptop's own
touchpad.

`.github/workflows/windows.yml` runs the same checks on a hosted Windows machine, which has no graphics card.

## Unit and integration tests

| File                       | Covers                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `tests/simulation.test.ts` | Geometry, motion, program execution, sensing, collisions, determinism, metrics, forensics              |
| `tests/engine.test.ts`     | Drive and energy model, registry combinations, validation, directional checks, sweeps, arenas, speed   |
| `tests/program.test.ts`    | Inserting, moving, updating and removing nested blocks                                                 |
| `tests/learning.test.ts`   | Assembly, coach, objectives, quiz answers against the simulator, guided experiments, prediction review |
| `tests/project.test.ts`    | Import, export, rejection of bad files, CSV, undo, projects, saving, migration                         |

## Browser tests

Each file in `e2e/` serves the build itself and uses fresh browser profiles. Every test fails on a page error, a console
error or any request to another host.

| File                   | Covers                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| `journey.test.mjs`     | Fail, investigate, correct, succeed, compare, reopen; a sweep point against a real run              |
| `workbench.test.mjs`   | Dragging a part in 3D, parameters, missing parts, motor mismatch, branches, saved programs          |
| `workspace.test.mjs`   | Arena editing; separate projects, export, import and a damaged file                                 |
| `environment.test.mjs` | Running with the network off, a graphics reset, the quiz, and layout at 390, 1024, 1366 and 1920 px |
