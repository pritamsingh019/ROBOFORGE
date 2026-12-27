# Three-minute demonstration

## Before you start

1. Plug in the charger and close other heavy programs.
2. Run `npm run build`, then `npm run preview`, and open <http://localhost:4173>. Work is stored per address, so check the port.
3. Press F11 for full screen. If the text is small on the projector, use Ctrl and +.
4. Click the project name → **New project**, so the history is empty. Select **Corridor Breach**.
5. Rehearse once, then create another new project.

## Script

**0:00 – 0:25 · The problem** _(Design, rover in view)_

> When a robot fails, the tempting fix is to change something and hope. Engineers do it differently: they predict, test,
> read the evidence, and change one thing. ROBOTFORGE is a laboratory for learning exactly that. This rover has to carry
> a six-kilogram relief payload through a collapsed corridor without touching anything.

**0:25 – 0:55 · Commit to a prediction** _(Predict → "Reaches the beacon without contact" → Run and compare → 2×)_

> It has a range sensor and a program that steers around obstacles. The sensor sees 30 centimetres ahead. Before I may
> learn anything, I have to commit: I predict it reaches the beacon.

> _(it hits)_ It didn't. And the program did react, so why did it still crash?

**0:55 – 1:35 · Evidence, not guesses** _(Investigate → click the time beside "Impact" → Follow)_

> Every number here comes from the recording of that run. The slab was first seen at 3.40 seconds. The program reacted
> three hundredths of a second later, with 26 centimetres left. But at this speed and weight the rover needs 33 to stop.
> Clicking the time takes me to the moment of impact: still moving, at 0.31 metres per second.

> So the code was right. The sensor simply could not see as far as the rover needs to stop.

**1:35 – 2:10 · One correction** _(Apply correction and predict → "Reaches the beacon…" → Run and compare → 8×)_

> The correction changes one thing: the range, from 30 to 60 centimetres. Same robot, same program. I predict again.

> _(it arrives)_ Mission complete.

**2:10 – 2:35 · Prove it** _(Optimize)_

> Side by side: one collision became none, and the rover finished with 16 centimetres of clearance. Only one input was
> changed, so I know what made the difference. The simulation is deterministic, so anyone can repeat this result exactly.

**2:35 – 3:00 · The surprise** _(Parameter sweep → From 0.2, To 1.4, Runs 13 → Run 13 simulations)_

> So is more range always better? Thirteen full simulations say no. Below half a metre it crashes. But above one metre it
> fails again, because it swerves for things that were never in its way. Good engineering is finding that window, and
> knowing why it is there. That is ROBOTFORGE, and all of it runs on this laptop, without the internet.

## If someone asks

| Question                    | Answer                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Is the physics real?        | A simplified model of motors, battery, grip and mass. It is not calibrated against a real rover     |
| Is the failure scripted?    | No. Change the speed, payload or sensor and the result changes. Try 40 RPM with the original sensor |
| Is the coach an AI?         | No. It uses fixed rules on the current design and recording                                         |
| What happens at 1.4 m?      | A side beam sees Slab A although the path is clear. The detours end at the north wall, at 35.8 s    |
| Could it run real hardware? | Not today. The controller interface is separate, which is where that would connect                  |

## If something goes wrong

- **Blank 3D view:** press F5. Work is saved.
- **Projects missing:** the address or port differs from last time. Close other servers and start again.
- **Slow picture:** plug in the charger and check `edge://gpu` or `chrome://gpu` for "WebGL: Hardware accelerated".
- **No server:** the screenshots in `docs/screenshots/` follow the same story.
