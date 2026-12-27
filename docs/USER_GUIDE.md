# User guide

The left rail lists the seven stages. The left panel holds the current task, the right panel shows part settings or
measured data, and **Learn** is always one tab away. Drag a panel's inner edge to resize it, or hide it from the
status bar. The status bar also says whether the design can run and, if not, why.

**Run experiment** works from every stage. Undo is Ctrl+Z and redo is Ctrl+Shift+Z.

## 1. Design

Choose a mission and read its brief. **Arena editor** changes the layout: drag obstacles, the start pad or the beacon
in the 3D view, or type positions and sizes. Editing a built-in mission creates your own copy. Arenas can be saved by
name. An arena whose start is blocked or whose beacon is covered is reported before you run it.

![Design](screenshots/1-design.jpg)

## 2. Construct

Drag a part onto the chassis to fit it, along the chassis to move it, or away to remove it. The buttons do the same.
**Exploded** separates the assembly. The Inspector offers different chassis, motors, batteries and sensors and sets
their dimensions. _Calculated behaviour_ updates as you change them.

![Construct](screenshots/2-construct.jpg)

## 3. Program

Click a block to add it at the highlighted line, or drag it into place. **If obstacle** can look in any direction,
left, ahead or right, and can ignore anything beyond a distance you set. **Repeat** runs until the mission ends or a
fixed number of times. Warnings point at blocks that cannot do anything, such as a check to the left with a sensor that
only looks ahead. Three examples are included, and you can save your own programs.

![Program](screenshots/3-program.jpg)

## 4. Predict

Choose an outcome and explain your reasoning. Estimates of time and distance are optional. After the run they are
compared with the measured values. The reasoning is kept for you and is not graded.

![Predict](screenshots/4-predict.jpg)

## 5. Simulate

Playback runs from 0.5× to 8×. Speed never changes the result. Pause to advance in steps of 0.1 s. The timeline
shows the active block, sensor range and wheel speeds; drag it to revisit any moment once the run has finished.

![Simulate](screenshots/5-simulate.jpg)

## 6. Investigate

Each finding lists its evidence. Click a time to jump to it. Values marked _derived_ were calculated from the
recording; the rest were read from it. Then come the cause, the principle behind it, a correction and a follow-up
experiment. **Apply correction** changes only the settings it names and takes you back to Predict. You can write down
your own conclusion and export the recording as CSV.

![Investigate](screenshots/6-investigate.jpg)

## 7. Optimize

**Experiments** lists every run. _Compare_ puts two side by side, with what was changed and what was gained and given
up. _Edit from here_ restores a run's design. **Parameter sweep** runs one full simulation for each value of a
parameter. Its summary describes only the values tested; it does not claim to find the best possible design.

![Optimize](screenshots/7-optimize.jpg)

## Learn

- **Coach:** a question about your current design, then a hint, then the working, plus the mission's objectives
- **Guided:** four experiments that isolate one idea each
- **Quiz:** eight questions
- **Concepts:** nine principles, with their formulas

The coach uses fixed rules. It is not an AI model and does not hold a conversation.

## Projects

Click the project name to rename, duplicate, create, delete, export or import. A project keeps up to 40 runs. When a
project file is imported, its runs are simulated again; results in the file are not trusted.
