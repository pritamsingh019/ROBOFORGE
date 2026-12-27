# Testing

```sh
npm run typecheck
npm run lint
npm run format:check
npm test               # unit and integration tests
npm run test:e2e       # builds, then drives the production build in Chromium
```

The browser tests need Chromium once: `npx playwright install chromium`.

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

| File                   | Covers                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `journey.test.mjs`     | Fail, investigate, correct, succeed, compare, reopen; a sweep point against a real run     |
| `workbench.test.mjs`   | Dragging a part in 3D, parameters, missing parts, motor mismatch, branches, saved programs |
| `workspace.test.mjs`   | Arena editing; separate projects, export, import and a damaged file                        |
| `environment.test.mjs` | Running with the network off, the quiz, and layout at 390, 1024, 1366 and 1920 px          |
