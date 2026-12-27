# Component registry

All selectable parts are data in [`src/sim/registry.ts`](../src/sim/registry.ts). The simulator, validation, 3D model and
Inspector read the same entries. The values are plausible for a rover of this size, but illustrative: they are not
taken from datasheets of real products.

## Chassis

| Part         | Plate density | Front rack | Purpose                                  |
| ------------ | ------------- | ---------- | ---------------------------------------- |
| Plate        | 20 kg/m²      | Yes        | Simple rectangle with wide corners       |
| Tapered nose | 18.5 kg/m²    | Yes        | Cut front corners                        |
| Round        | 17 kg/m²      | No         | Elliptical deck with no corners to catch |

## Motors

| Part        | Stall torque | No-load speed | Driver torque limit | Highest voltage | Mass    |
| ----------- | ------------ | ------------- | ------------------- | --------------- | ------- |
| Standard    | 0.50 N·m     | 220 RPM       | 0.18 N·m            | 14.8 V          | 0.35 kg |
| High-torque | 1.10 N·m     | 110 RPM       | 0.40 N·m            | 14.8 V          | 0.50 kg |
| High-speed  | 0.32 N·m     | 380 RPM       | 0.12 N·m            | 11.1 V          | 0.28 kg |

Torque and speed are per motor at 11.1 V, at the gearbox output.

## Sensors

| Part                  | Beams            | Longest range | Mass    |
| --------------------- | ---------------- | ------------- | ------- |
| Five-beam range array | 5 across 40°     | 2 m           | 0.10 kg |
| Single-beam laser     | 1 straight ahead | 4 m           | 0.05 kg |
| Wide-angle array      | 9 across 70°     | 1.2 m         | 0.12 kg |
| Planar scanner        | 19 across 180°   | 3 m           | 0.25 kg |

## Batteries

| Part     | Voltage | Capacity | Mass   |
| -------- | ------- | -------- | ------ |
| Compact  | 7.4 V   | 16 Wh    | 0.3 kg |
| Standard | 11.1 V  | 44 Wh    | 0.6 kg |
| Large    | 14.8 V  | 80 Wh    | 1.1 kg |

## Compatibility

These combinations are refused by both the interface and the simulator:

- a battery voltage above the motor's limit
- a front rack on the round chassis
- a chassis too wide for its wheels
- a missing drive module or battery

## Adding a part

Add an entry with a new `id` to the matching list. It then appears in the Inspector, can be simulated and is accepted
in project files. A test runs every compatible combination, and its expected count must be updated. A new chassis needs
an `outline` that returns a convex polygon. A new sensor uses the generic 3D head unless one is added in
`src/scene/robotModel.ts`.
