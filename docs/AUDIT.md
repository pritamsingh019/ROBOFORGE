# Feature audit

Verified by the automated tests (`npm test`) and by operating the production build in Chromium with software
rendering. Screenshots are in [screenshots/](screenshots/).

## Status by environment

| Environment | Works                                                                                      | Limits                                                     |
| ----------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Design      | Three missions, objectives from finished runs, live calculated motion                      | Missions are authored in code; there is no arena editor    |
| Construct   | Drag to fit, move or remove both drives, sensor and payload; equivalent buttons and fields | One chassis type and one of each component                 |
| Program     | Seven block types, nesting, click or drag, live validation; every block executes           | No undo, variables, or named programs                      |
| Predict     | Outcome, reasoning and optional time estimate, checked against the result                  | Reasoning text is stored but not assessed                  |
| Simulate    | Live fixed-step run, pause, step, abort, speed, telemetry                                  | Kinematic model only                                       |
| Investigate | Diagnoses from the recording, evidence linked to times, scrubbing, replay, event log       | Known failure types only                                   |
| Optimize    | Run history, two-run comparison, ghost trail, changed inputs, repeatability check          | Two runs at a time; no parameter sweep or recording export |
| Tutor       | Question, hint, working, with numbers from the current design                              | Rule-based and does not converse                           |

## Computed and authored

- **Computed at run time:** motion, sensing, collisions, events, metrics, diagnoses, tutor numbers, objectives.
- **Authored content:** mission layouts, reference routes, starting designs and explanatory text. Starting designs are
  chosen to fail. Their failures are not scripted; they result from the simulation.
- **Constants, not measurements:** motor torque, friction and platform mass.
- **Decorative only:** rebar, straps, casters and floor marks.

## Experiments run in the application

| Experiment                         | Measured result                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| Wheel diameter 80 / 120 / 180 mm   | Forward speed 0.461 / 0.691 / 1.037 m/s                                               |
| Motors 80/80, 80/77, 77/80 RPM     | Straight and complete; right arc into a collision; left arc, stops short              |
| Sensor range 0.40 / 0.75 / 1.40 m  | Slab A first seen at 3.05 / 2.54 / 1.60 s; late detection / success / needless detour |
| Collision, default Corridor Breach | 3.84 s at 0.25 m/s; marker, log and telemetry agree on the time                       |
| Braking before that collision      | 0.57 m/s² measured from recorded wheel speeds; the model limit is 0.57 m/s²           |
| Correction: range 0.40 → 0.75 m    | Collisions 1 → 0, final distance to beacon 4.75 → 0.40 m                              |
| Built from a bare chassis by hand  | Hand-written program completes Corridor Breach in 22.95 s                             |

## Defects found and fixed in this audit

- Construct offered sliders only. Parts can now be assembled, moved and removed.
- A motor mismatch was blamed for any undetected collision. It must now pass a matched-motor re-simulation.
- Wheel rotation in 3D was inferred from the path. It now uses recorded encoder travel, so slip is visible.
- Telemetry showed only wheel speed, which misleads during contact. Ground speed is now shown as well.
- Stopping evidence lacked a measured deceleration. It is now calculated from the recording.
- Reopened runs were not checked against their saved fingerprint. They now are.
- The tutor and learning objectives did not exist.
