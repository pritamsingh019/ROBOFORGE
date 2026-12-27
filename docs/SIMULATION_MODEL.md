# Simulation model

This is an acceleration-limited **kinematic** model of a planar rover. It is not a rigid-body physics
engine and its numbers have not been calibrated against hardware.

## Time and determinism

The simulation advances in fixed 10 ms ticks. Display rate and playback speed only change how many
ticks run per displayed frame. There is no randomness, so equal inputs give equal recordings. Each
run's fingerprint is a hash of every recorded frame and event. Bit-identical results are expected on
the same JavaScript engine; trigonometric functions may round differently in another one.

Each tick: the program reads the sensor and encoders → wheel speeds ramp towards the command → the
pose is integrated → collisions are resolved → the sensor is updated → end conditions are checked →
the state is recorded. Every second tick is recorded, plus every tick with an event.

## Motion

- Wheel surface speed: `v = RPM · 2π/60 · diameter/2`
- Body speed `v = (v_L + v_R)/2`, yaw rate `ω = (v_R − v_L)/wheelbase`, integrated as an exact arc
- Acceleration limit: `a = min(2T/(r·m), μg)`, with T = 0.18 N·m per motor and μ = 0.6
- Mass: 2.2 kg + 20 kg/m² × chassis area + payload
- Stopping distance: `v²/2a`

These constants are plausible illustrative values chosen for a rover of this size. The same limit is applied
separately to each wheel surface speed, including in turns; rotational inertia is not modelled.

## Components

Both drive modules must be fitted for a run to start. Without a sensor every beam reads clear. Without a
payload its mass, and a front rack's extra length, are removed. Drive modules share one axle line, so
moving either one changes the wheelbase symmetrically.

## Sensing

Five ideal beams at −20°, −10°, 0°, +10° and +20° lie in one horizontal plane at the sensor's height.
A beam passes over any obstacle lower than that. There is no noise, latency or beam width.

## Collisions

The body is a rectangle covering the chassis, wheels and front rack. Obstacles are convex polygons;
pillars are 16-sided. A step that would overlap an obstacle is refused, so the body stays at its last
clear pose while the wheels slip and the encoders keep counting. There is no bounce, sliding or
damage. A new contact counts as a new collision after 0.25 s of free motion or on touching a different
obstacle. Three collisions, or 3 s of continuous blocked contact, abort the mission. Ground clearance is
ignored: every obstacle blocks the body, whatever its height.

## Program semantics

| Block               | Behaviour                                                                            |
| ------------------- | ------------------------------------------------------------------------------------ |
| Move forward / back | Drives at the configured motor speeds until mean encoder travel reaches the distance |
| Turn                | Halts, then pivots at half the mean drive speed. Left is positive                    |
| Stop                | Brakes until both wheels are at rest                                                 |
| Wait                | Commands zero speed for the given time, including any braking                        |
| If obstacle         | Reads the sensor once. True if any beam has a return within range                    |
| Repeat              | Runs the enclosed sequence the given number of times                                 |

A drive slows to finish on its mark when the next block needs a halt. If the next block is a drive in the same
direction or an unevaluated **If obstacle**, it hands over at speed, so sensing loops run
continuously and stopping distance matters. The controller has no position feedback.

## Metrics

- **Path length:** distance actually travelled by the body, excluding wheel slip.
- **Route deviation:** distance from the rover's centre to the nearest point of the mission's reference
  route, over all recorded frames.
- **Completion:** the rover's centre enters the target zone. The run ends at that moment.

Energy, battery life and efficiency are not modelled and therefore not reported.

## Forensics

Rules read the finished recording. Evidence is marked `recorded` when it is read directly from the
recording or configuration, and `derived` when it is calculated from them.

| Finding            | Established by                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Late detection     | Program reacted, but hit the obstacle while still braking                                                                                                 |
| Pivot clearance    | Program stopped, then a corner struck during the turn                                                                                                     |
| Off-path trigger   | An avoidance was triggered only by returns outside the body's width                                                                                       |
| Bypass too short   | Program reacted, resumed driving, then hit                                                                                                                |
| Never checked      | Sensor saw the obstacle but no check returned true before impact                                                                                          |
| Sensor overshoots  | No return; replaying the poses without obstacle height shows beams crossing it                                                                            |
| Sensor missing     | A collision in a run with no sensor fitted                                                                                                                |
| Blind spot         | No beam would have met the obstacle at any recorded pose                                                                                                  |
| Heading drift      | Heading changed by more than 5° in forward drives with unequal motors. For a collision, a re-simulation with matched motors must also avoid that obstacle |
| Ended short / late | No contact, and the program or the clock ran out                                                                                                          |

Rules are heuristics over a known set of failure types. A run with several interacting faults may
need more than one correction, and a suggested value is not guaranteed to complete the mission.
