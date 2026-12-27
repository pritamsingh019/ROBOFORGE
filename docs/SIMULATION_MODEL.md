# Simulation model

A planar **kinematic** model whose accelerations are limited by a simple motor, battery and traction model. It is not a
rigid-body physics engine and its numbers have not been calibrated against hardware.

## Time and determinism

The simulation advances in fixed 10 ms ticks. Display rate and playback speed only change how many ticks run per
displayed frame. There is no randomness, so equal inputs give equal recordings. A run's fingerprint is a hash of every
recorded frame and event. Bit-identical results are expected on the same JavaScript engine; trigonometric functions may
round differently in another one.

Each tick: the program reads the sensor and encoders → wheel speeds move towards the command → the pose is integrated →
collisions are resolved → the sensor is updated → end conditions are checked → the state is recorded. Every second tick
is recorded, plus every tick with an event.

## Motion

- Wheel surface speed `v = RPM · 2π/60 · r`, with `r` half the wheel diameter
- Body speed `v = (v_L + v_R)/2`, yaw rate `ω = (v_R − v_L)/wheelbase`, integrated as an exact arc
- Mass = chassis area × density + 0.8 kg electronics + every fitted part

## Drive

Each wheel moves half the mass `m`. Symbols: `T_s` stall torque, `ω_0` no-load speed, `V` battery voltage, `V_r` rated
voltage, `T_lim` driver torque limit, `μ = 0.6`, `c = 0.015` rolling resistance, `g = 9.81 m/s²`.

| Quantity          | Equation                                                               |
| ----------------- | ---------------------------------------------------------------------- |
| Available torque  | `T(v) = min(T_lim, T_s·V/V_r · (1 − v/(r·ω_0·V/V_r)))`, not below zero |
| Acceleration      | `a(v) = min(2T(v)/(r·m), μg) − cg`                                     |
| Braking           | `b = min(2T_lim/(r·m), μg) + cg`, independent of speed                 |
| Stopping distance | `v²/2b`                                                                |
| Top speed         | the speed at which available torque equals rolling load                |

A commanded speed above the top speed is not reached. The limits apply to each wheel separately, also in turns.
Rotational inertia and load transfer are not modelled.

## Energy

For each wheel, torque `T = (a + cg)·m·r/2`, current `I = T/k` and power `P = I²R + Tω`, with the constants of an ideal
DC motor: `k = V_r/ω_0`, `R = V_r·k/T_s`. Negative power counts as zero, so braking recovers nothing. Controller and
sensor draw a constant 2.5 W. A blocked motor draws its stall power at the torque limit.

Gearbox, driver and battery losses are left out, so the result is a **model estimate for comparing designs**. It is not
a prediction of battery life. The interface labels it as a model.

## Sensing

Ideal beams lie in one horizontal plane at the sensor's height. A beam passes over any obstacle lower than that. The
reading is the exact distance to the first surface within the range setting and the sensor's longest range. There is
no noise, latency, beam width or dependence on material. Without a sensor every beam reads clear.

## Collisions

The body is the convex hull of the chassis outline, wheels and front rack. Obstacles are convex polygons; pillars have
16 sides. A step that would overlap an obstacle is refused, so the body stays at its last clear pose. In the tick of an
impact the wheels keep their speed. Afterwards the motors stall, or, if the torque limit exceeds the grip, the wheels
slip and the encoders keep counting. There is no bounce, sliding or damage.

A new contact counts as a new collision after 0.25 s of free motion or on touching a different obstacle. Three
collisions, or 3 s of continuous blocked contact, abort the mission. Ground clearance is ignored: every obstacle blocks
the body, whatever its height.

## Program semantics

| Block             | Behaviour                                                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forward / Reverse | Drives at the configured motor speeds until mean encoder travel reaches the distance                                                                                             |
| Turn              | Halts, then pivots at half the mean drive speed. Left is positive                                                                                                                |
| Stop              | Brakes until both wheels are at rest                                                                                                                                             |
| Wait              | Commands zero speed for the given time, including any braking                                                                                                                    |
| If obstacle       | Reads the sensor once. True if a beam in the chosen direction has a return within the chosen distance. Ahead is within 25° of the heading; left and right run from there to 115° |
| Repeat            | Runs the enclosed blocks a number of times, or until the mission ends                                                                                                            |

A drive slows to finish on its mark when the next block needs a halt. If the next block is a drive in the same direction
or an unevaluated **If obstacle**, it hands over at speed, so sensing loops run continuously and stopping distance
matters. The controller has no position feedback.

## Metrics

- **Path length:** distance travelled by the body, excluding wheel slip
- **Route deviation:** distance from the rover's centre to the mission's reference route, over all recorded frames
- **Clearance:** smallest gap between body and obstacles, sampled every 0.1 s
- **Completion:** the rover's centre enters the target zone, which ends the run

## Forensics

Rules read the finished recording. Evidence is marked `recorded` when read directly from the recording or
configuration, and `derived` when calculated from them.

| Finding            | Established by                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Late detection     | The program reacted, but the rover hit the obstacle while still braking                                                                                   |
| Pivot clearance    | The program stopped, then a corner struck during the turn                                                                                                 |
| Off-path trigger   | An avoidance was triggered only by returns outside the body's width                                                                                       |
| Bypass too short   | The program reacted, resumed driving, then hit the same or another obstacle                                                                               |
| Never checked      | The sensor saw the obstacle but no check returned true before impact                                                                                      |
| Sensor overshoots  | No return; replaying the poses without obstacle height shows beams crossing it                                                                            |
| Sensor missing     | A collision in a run with no sensor fitted                                                                                                                |
| Blind spot         | No beam would have met the obstacle at any recorded pose                                                                                                  |
| Heading drift      | Heading changed by more than 5° in forward drives with unequal motors. For a collision, a re-simulation with matched motors must also avoid that obstacle |
| Ended short / late | No contact, and the program or the clock ran out                                                                                                          |

Rules are heuristics over a known set of failure types. A run with several interacting faults may need more than one
correction, and a suggested value is not guaranteed to complete the mission.
