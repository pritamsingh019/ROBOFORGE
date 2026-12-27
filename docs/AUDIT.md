# Release audit

What the previous version lacked, and the defects found while building and testing this one. Current behaviour is in
[ACCEPTANCE.md](ACCEPTANCE.md).

## State before this release

| Area          | Finding                                                                          | Now                                                  |
| ------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Interface     | Small text, fixed panels, low contrast between areas                             | New design system; resizable and collapsible panels  |
| 3D view       | Plain shapes, always redrawing                                                   | Detailed parts and dimensions; draws only on change  |
| Components    | One chassis, motor and sensor, no battery; constants in code                     | Registry of 13 parts with compatibility rules        |
| Motion        | One fixed acceleration limit                                                     | Torque–speed line, battery voltage, separate braking |
| Energy        | Not modelled                                                                     | Model estimate, labelled as such                     |
| Program       | Example repeated an unexplained fixed number of times; no undo or saved programs | Repeats until the mission ends; undo; named programs |
| Sensing       | A check could not tell left from right                                           | Direction and distance conditions                    |
| Arenas        | Authored in code only                                                            | Editor                                               |
| Optimize      | Two-run comparison only                                                          | Sweeps, trade-offs, CSV export                       |
| Workspace     | One unnamed workspace                                                            | Projects, libraries, validated import and export     |
| Learning      | Hints and objectives only                                                        | Guided experiments, quiz, concepts, reflection       |
| Browser tests | None in the repository                                                           | 14 against the production build                      |

## Defects found by testing and fixed

- Importing a project with an edited arena renamed its obstacles. Identical runs were reported as different.
- One bundled font was fetched only when a run first needed it, so it was missing if the server had stopped by then.
- A sweep described a trade-off when the difference was zero at the precision shown.
- A failed sidestep into a second obstacle was explained as if the first had been hit.
- The 3D view stayed blank after a graphics reset, for example after sleep. It now redraws.
- At 1280 px the mission's subtitle ran into the camera buttons.
- The timeline was drawn 900 px wide for a moment when it first appeared, which widened narrow pages.
- Edge could request the tab icon after the network was switched off. The icon is now part of the page.
- A quiz answer was checked against a constant, which proved nothing. It now uses the simulator's integrator.

## Changes to earlier tests

No test was removed or skipped. Four expectations changed because the model did:

- **Wheel size:** larger wheels now also accelerate more slowly, so the speeds are compared after settling, exactly.
- **Braking:** braking and accelerating now have separate limits, and each is checked.
- **Pivot start:** the moment of rest is found by forward speed, since the turn can begin between two recorded frames.
- **Correction test:** _Blocked Side_ is not in the list of missions fixed by one setting, because its fault is in the
  program. Separate tests cover its diagnosis and its solution.

## Computed, authored and decorative

- **Computed at run time:** motion, sensing, collisions, events, energy, metrics, diagnoses, coach numbers, objectives
- **Authored:** missions, reference routes, starter designs and explanatory text. Starter designs are chosen to fail; the
  failures themselves come from the simulation
- **Illustrative constants:** component data, friction and rolling resistance
- **Decorative:** rebar, straps, wires, circuit board, caster and floor marks
