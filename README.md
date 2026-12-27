# ROBOTFORGE

An interactive robotics engineering laboratory that runs entirely in the browser. Design a
differential-drive rescue rover, program it, predict what it will do, run the experiment, then use
the recorded evidence to find out why it failed.

**Design → Construct → Program → Predict → Simulate → Investigate → Optimize**

## Run it

```sh
npm install
npm run dev        # development server
npm run build      # type-check and production build into dist/
npm run preview    # serve the production build
npm test           # simulation, forensics and editor tests
npm run lint
npm run format:check
```

After installation nothing is fetched from the network. Fonts are bundled, there is no backend, and
work is saved in the browser's local storage.

## Try this first

1. Open **Corridor Breach**. Compare _Stopping distance_ with _Sensor reach past bumper_.
2. Go to **Predict**, choose an outcome and run the experiment. The default rover hits Slab A.
3. In **Investigate**, click a time in the evidence table to see that moment in 3D.
4. Apply the correction, predict again and rerun. **Optimize** compares the two runs.
5. Now set the sensor range to 1.4 m. More range is not always better; the forensics explain why.

To build a rover yourself, open **Construct**, choose _Strip to chassis_ and drag the parts back on.

The other missions fail for different reasons: a sensor mounted too high, and mismatched motors.

## How it is organised

| Path            | Responsibility                                                                       |
| --------------- | ------------------------------------------------------------------------------------ |
| `src/sim/`      | Kinematics, sensing, program interpreter, recorder, metrics, forensics. No UI code.  |
| `src/learning/` | Rule-based tutor and learning objectives, computed from the design and finished runs |
| `src/state/`    | Application state, playback, saved runs, program editing                             |
| `src/scene/`    | Three.js rendering. Reads simulation output, never changes it                        |
| `src/ui/`       | React panels, timeline and controls                                                  |
| `tests/`        | Acceptance and unit tests                                                            |

The model, its assumptions and its limits are described in
[docs/SIMULATION_MODEL.md](docs/SIMULATION_MODEL.md). What has been verified, and what is missing, is in
[docs/AUDIT.md](docs/AUDIT.md).

## Extending it

- **Mission:** add an entry to `MISSIONS` in `src/sim/missions.ts`.
- **Program block:** add it to the `Block` union in `src/sim/types.ts`, run it in
  `src/sim/interpreter.ts`, and list it in `src/ui/ProgramPanel.tsx`. The type checker flags the rest.
- **Diagnosis:** add a rule in `src/sim/diagnostics.ts`. Rules may only use recorded frames and
  events, and must label anything recomputed as `derived`.
