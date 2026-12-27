# Architecture

A static single-page application: React for panels, plain Three.js for the 3D view, Zustand for state. There is no
server.

| Path            | Responsibility                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `src/sim/`      | Registry, motion, sensing, program interpreter, recorder, metrics, forensics, sweeps, arenas. No UI |
| `src/learning/` | Coach rules, objectives, guided experiments, quiz, concepts, prediction review                      |
| `src/state/`    | Workspace store, undo, projects, saving, validated import and export                                |
| `src/scene/`    | Three.js rendering. Reads simulation output and never changes it                                    |
| `src/ui/`       | Panels, timeline and controls                                                                       |
| `tests/`        | Unit and integration tests                                                                          |
| `e2e/`          | Browser tests against the production build                                                          |

## Data flow

```
mission + robot + program ──► Simulation ──► Recording (frames + events)
                                                 │
                 ┌──────────────┬────────────────┼──────────────┐
              metrics        diagnose        3D playback      timeline
                 └──────┬───────┘
                     Run (inputs + results) ──► history, comparison, learning, export
```

- A **recording** holds a copy of its inputs, so later edits cannot change what it shows.
- A saved **run** stores inputs and results but no frames. Opening it simulates it again and compares the fingerprint.
- Forensics use only the recording. Counterfactual checks run the same simulator with one input changed.
- Rendering happens only when something changes.

## State and saving

`store.ts` holds the open project. Changes to the robot, program or arena are undoable; a continuous slider drag counts
as one step. The workspace is saved to local storage 250 ms after a change and when the page closes. Work from the
previous release is migrated. Data that cannot be read is set aside, not overwritten.

`parse.ts` checks everything that comes from storage or a file: types, ranges, nesting depth and counts. Imported runs
are simulated again. No imported content is ever executed as code or inserted as HTML.

## Extension points

These interfaces are used by the current product. The integrations named in the last column **do not exist yet**.

| Interface                         | Used today by                 | Would allow                                |
| --------------------------------- | ----------------------------- | ------------------------------------------ |
| `Controller`, `ControllerFactory` | Block interpreter             | Python, or a remote or hardware controller |
| Registry entries                  | All parts                     | New chassis, motors, sensors and batteries |
| `driveModel()`                    | Wheel dynamics and energy     | A more detailed or calibrated motor model  |
| `Recording`                       | Metrics, forensics, rendering | Playback of another simulator's data       |
| `TutorSource`                     | Rule-based coach              | A locally run language model               |

`Controller.tick()` receives only wheel speeds, encoders and sensor ranges, so a controller cannot see the true
position. `Simulation` itself assumes a two-wheeled ground vehicle. Arms, legs and drones would each need a new
simulator that produces its own recording.

## Extending

- **Mission:** add an entry to `MISSIONS` in `src/sim/missions.ts`.
- **Part:** see [COMPONENTS.md](COMPONENTS.md).
- **Program block:** add it to the `Block` union in `src/sim/types.ts`, run it in `src/sim/interpreter.ts`, read it in
  `src/state/parse.ts` and list it in `src/ui/ProgramPanel.tsx`. The type checker flags the rest.
- **Diagnosis:** add a rule in `src/sim/diagnostics.ts`. It may use only recorded frames and events, and must label
  anything recomputed as `derived`.
- **Quiz question:** add it to `src/learning/checks.ts` with a `verify` function that recomputes the answer.
