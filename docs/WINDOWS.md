# Windows qualification

**Status: not yet qualified on a Windows laptop.** The software has been run on a hosted Windows Server machine. That
machine has no graphics card, so nothing here says how fast or how good the 3D view is on a laptop.

## Verified on hosted Windows

Windows 10.0.26100 x64 (Windows Server), Microsoft Edge 159, Node.js 22.24, 4 processor threads, software rendering.

| Step                                                         | Result |
| ------------------------------------------------------------ | ------ |
| `npm install`, type check, lint, formatting, 96 tests, build | Pass   |
| Dragging a part, assembly, removal and undo                  | Pass   |
| Programs, branches and obstacle avoidance                    | Pass   |
| Collisions, evidence, timeline scrubbing, comparison, sweep  | Pass   |
| Saved programs, separate projects, export, import, reload    | Pass   |
| Full run and all stages with the network off                 | Pass   |
| Recovery after a graphics reset                              | Pass   |

| Corridor Breach range | Outcome          | Finding                                          | Time    | Collisions |
| --------------------- | ---------------- | ------------------------------------------------ | ------- | ---------- |
| 0.30 m                | Mission aborted  | Slab A detected too late to stop                 | 7.03 s  | 1          |
| 0.60 m                | Mission complete | Beacon reached with no contact                   | 23.40 s | 0          |
| 1.40 m                | Mission aborted  | Detoured around Slab A, which was not in the way | 35.80 s | 1          |

These equal the results on Linux. With software rendering the 3D view ran at 7 to 13 frames per second. Edge often reset
its graphics driver 2 to 4 seconds after starting on this machine; the application recovered every time.

## To do on the laptop

In PowerShell or Command Prompt run:

```powershell
git clone https://github.com/pritamsingh019/ROBOFORGE.git
cd ROBOFORGE
npm install
npm run qualify
```

It takes several minutes and ends with a summary, also saved in `qualification\report.json` beside ten screenshots.

| Check                                 | Expected                                                             |
| ------------------------------------- | -------------------------------------------------------------------- |
| `passed`                              | `true`                                                               |
| `hardwareRendering`                   | `true`, with the name of the laptop's graphics card under `graphics` |
| `framesPerSecond`                     | 30 or more. 60 is typical of a laptop display                        |
| Three runs                            | The outcomes and times in the table above                            |
| Wi-Fi off, reload the page, run again | Works. The preview server runs on the laptop itself                  |
| Drag a part with the touchpad         | The part follows, fits and can be removed                            |
| Projector connected                   | The 3D view remains visible and text is readable                     |
