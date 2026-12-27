# Acceptance report

Version 1.0.0. Results come from the automated tests and from operating the production build in Chromium with software
rendering on Linux. Windows results are in [WINDOWS.md](WINDOWS.md).

## Checks

| Check             | Result                                          |
| ----------------- | ----------------------------------------------- |
| Type check        | Pass                                            |
| Lint              | Pass, no warnings                               |
| Formatting        | Pass                                            |
| Unit, integration | 96 of 96 pass                                   |
| Browser           | 14 of 14 pass                                   |
| Production build  | Pass, 1.03 MB of JavaScript (287 kB compressed) |

## Qualification

| #   | Requirement                            | Evidence                                                                                  |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1   | Construction changes the configuration | Browser: dragging the payload off in 3D removes 6 kg; undo restores it                    |
| 2   | Removing a part affects the simulation | Browser: no battery blocks the run; no sensor gives a collision without detection         |
| 3   | Wheels affect motion                   | Unit and browser: speed scales with diameter                                              |
| 4   | Motor speeds change the path           | Browser: 90/110 RPM turns the rover by more than 20° in 1.5 m; equal motors stay straight |
| 5   | Sensors follow their settings          | Unit: range, height, offset, yaw and direction                                            |
| 6   | Instructions execute                   | Browser: 1 m and a 90° turn measured in the telemetry                                     |
| 7   | Branches execute                       | Browser: the rover takes the free side in Blocked Side                                    |
| 8   | Collisions are recorded                | Browser: log, evidence and telemetry agree                                                |
| 9   | Investigation uses recorded evidence   | Browser: clicking an evidence time shows that recorded frame                              |
| 10  | Corrections change the outcome         | Browser: aborted becomes complete                                                         |
| 11  | Runs repeat exactly                    | Unit and browser: same fingerprint, also after a reload                                   |
| 12  | Predictions are compared correctly     | Unit and browser: one wrong and one right prediction                                      |
| 13  | Sweeps match executed runs             | Unit: equal metrics; browser: same travel time                                            |
| 14  | Work survives reopening                | Browser: runs and quiz answers after a reload                                             |
| 15  | Works without internet                 | Browser: full run and all stages with the network off; no request to another host         |

## Measured results

| Experiment                             | Outcome          | Finding           | Time    | Energy (model) |
| -------------------------------------- | ---------------- | ----------------- | ------- | -------------- |
| Corridor Breach, starter (range 0.3 m) | Mission aborted  | Late detection    | 7.03 s  | 38 J           |
| … corrected to 0.6 m                   | Mission complete |                   | 23.40 s | 125 J          |
| … range 0.4 m                          | Mission aborted  | Pivot clearance   | 7.81 s  | 42 J           |
| … range 1.4 m                          | Mission aborted  | Off-path trigger  | 35.80 s | 193 J          |
| Low Debris Field, starter              | Mission aborted  | Sensor overshoots | 6.71 s  | 31 J           |
| … sensor lowered to 90 mm              | Mission complete |                   | 21.90 s | 86 J           |
| Open-Loop Transit, starter             | Mission aborted  | Heading drift     | 12.92 s | 50 J           |
| … motors matched at 77 RPM             | Mission complete |                   | 12.41 s | 40 J           |
| Blocked Side, starter                  | Mission aborted  | Bypass too short  | 15.08 s | 65 J           |
| … scanner and _Choose the free side_   | Mission complete |                   | 16.82 s | 63 J           |

## Completeness of this release

Weights reflect effort and importance and are a judgement. Scores count what was requested and verified.

| Deliverable              | Weight  | Score  | Held back by                                                   |
| ------------------------ | ------- | ------ | -------------------------------------------------------------- |
| Seven environments       | 35      | 34     | Forensics cover known failure types; sweeps vary one parameter |
| Visual redesign          | 15      | 13     | Not seen on real graphics hardware or reviewed by users        |
| Learning system          | 10      | 9      | Written reasoning is not assessed                              |
| Registry and workspace   | 10      | 9      | Parts are added in code, not in the interface                  |
| Local-first and security | 8       | 8      |                                                                |
| Engineering quality      | 10      | 9      | No run on a real laptop or with a screen reader                |
| Qualification            | 7       | 6      | One browser engine                                             |
| Documentation            | 5       | 5      |                                                                |
| **Total**                | **100** | **93** |                                                                |

This is the completeness of the rover laboratory, not of the long-term platform in [ROADMAP.md](ROADMAP.md).
