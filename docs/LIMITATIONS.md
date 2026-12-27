# Limitations

## Engineering accuracy

- The model has never been compared with a real rover. Use it to understand relationships and compare designs, not to
  predict a physical machine.
- Component values are illustrative and not from datasheets.
- Motion is planar. There is no tipping, suspension, load transfer, rotational inertia, ground clearance or sliding.
- Sensors are ideal, without noise, delay or failures. Motors, encoders and the battery do not drift, heat up or
  discharge. Only the design itself makes a rover fail.
- Energy leaves out gearbox, driver and battery losses.
- Collisions stop the body. Nothing bounces, moves or breaks.

## Product

- Only wheeled rovers with two driven wheels can be built.
- Program blocks have no variables, functions or parallel tasks. A program reads only the range sensor.
- Forensics recognise a fixed set of failures. Several faults at once may need several corrections.
- The coach follows rules and cannot answer free questions. Written reasoning is stored, not assessed.
- Sweeps vary one parameter (or both motor speeds together) and cover only the values tested.
- Data lives in one browser. There is no sync, sharing or collaboration.
- The interface is in English only and has one, dark, theme.

## Verification

- Browser tests run in Chromium with software rendering on Linux. Firefox, Safari, real graphics hardware and Windows have
  not been tested. The Windows instructions follow from the tools' own support, not from a test run.
- Controls have accessible names, visible focus and keyboard operation, but no screen reader was used to test them. The
  3D view itself needs a pointer; each action in it has an equivalent in the panels.
- No learners have used the product yet, so no claim is made about how well it teaches.
