# Roadmap

Nothing on this page is implemented. The order reflects dependencies, not dates.

1. **Validate the current model:** compare braking, turning and energy with a real rover, then publish the errors.
2. **Imperfect sensing:** seeded noise, delay and dropouts that keep runs repeatable.
3. **Richer programs:** variables, functions and encoder conditions; then Python in a local sandbox through the
   `Controller` interface.
4. **Hardware export:** programs for Arduino and ESP32, and a comparison of real and simulated logs.
5. **Rigid-body physics:** a physics engine as an alternative simulator that produces the same recording.
6. **More machines:** four-wheel and mecanum bases, then robot arms, drones and legged robots, each with its own model.
7. **ROS 2:** exchange of robot descriptions and recordings.
8. **Local tutor model:** a small model running on the user's computer behind `TutorSource`, evaluated against the rules
   before it is offered.
9. **Classroom use:** shared assignments, translations and studies with learners.
