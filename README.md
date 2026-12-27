# ROBOTFORGE

A robotics engineering laboratory that runs entirely in the browser. Design a rescue rover, program it, predict
what it will do, run the experiment, then use the recorded evidence to find out why it failed.

**Design → Construct → Program → Predict → Simulate → Investigate → Optimize**

![Investigating a collision](docs/screenshots/6-investigate.jpg)

## Run it

Needs Node.js 22.12 or newer.

```sh
npm install
npm run dev        # development server
npm run build      # type-check and production build into dist/
npm run preview    # serve the production build
```

Step-by-step instructions, including Windows, are in [docs/INSTALLATION.md](docs/INSTALLATION.md).

There is no backend, account, telemetry or external API. After installation nothing is fetched from the internet, and
work is saved in the browser.

## Try this first

1. Open **Corridor Breach** and compare _Stopping distance_ with _Sensor reach past the bumper_.
2. In **Predict**, choose an outcome and run the experiment. The starter rover hits Slab A.
3. In **Investigate**, click a time in the evidence to see that moment in 3D.
4. Apply the correction, predict again and rerun. **Optimize** compares the two runs.
5. Open **Optimize → Parameter sweep** and sweep the range from 0.2 m to 1.4 m. More range is not always better.

The other three missions fail for different reasons: a sensor mounted too high, mismatched motors, and a program that
always turns the same way.

## What it does

- **Design:** four missions and an editor for your own arenas
- **Construct:** drag parts onto a 3D rover; 3 chassis, 3 motors, 4 sensors and 3 batteries with compatibility checks
- **Program:** nestable blocks with loops and directional sensor checks, live validation, saved programs
- **Predict:** outcome, time and distance estimates, compared with what happened
- **Simulate:** a deterministic fixed-step run with live telemetry
- **Investigate:** diagnoses built only from the recording, with every value linked to its moment
- **Optimize:** run history, side-by-side comparison, trade-offs and parameter sweeps
- **Learn:** staged hints, guided experiments, a quiz and concepts, all computed from the same model

Projects, runs, rovers, programs and arenas can be named and saved. Projects export to a file; runs and recordings
export to CSV.

The simulation is a simplified model and is not calibrated against real hardware. Read
[docs/LIMITATIONS.md](docs/LIMITATIONS.md) before relying on a number.

## Documentation

| Document                                     | Contents                                              |
| -------------------------------------------- | ----------------------------------------------------- |
| [User guide](docs/USER_GUIDE.md)             | Every environment, step by step                       |
| [Demonstration](docs/DEMO.md)                | A three-minute script                                 |
| [Windows](docs/WINDOWS.md)                   | What has and has not been verified on Windows         |
| [Installation](docs/INSTALLATION.md)         | Windows, macOS and Linux; hosting the build           |
| [Architecture](docs/ARCHITECTURE.md)         | Modules, data flow and extension points               |
| [Simulation model](docs/SIMULATION_MODEL.md) | Equations, assumptions and forensic rules             |
| [Components](docs/COMPONENTS.md)             | The registry and how to add a part                    |
| [Testing](docs/TESTING.md)                   | What is tested and how to run it                      |
| [Limitations](docs/LIMITATIONS.md)           | What the product does not do or prove                 |
| [Roadmap](docs/ROADMAP.md)                   | Long-term ideas, none of them implemented             |
| [Acceptance report](docs/ACCEPTANCE.md)      | Verified behaviour, with measured results             |
| [Audit](docs/AUDIT.md)                       | State before this release and defects found and fixed |
