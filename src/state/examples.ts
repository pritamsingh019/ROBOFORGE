import type { Block, Program } from '../sim/types';

/** Example programs. Ids are created on load so blocks stay unique. */
const id = () => crypto.randomUUID().slice(0, 8);
const forward = (distance: number): Block => ({ id: id(), kind: 'forward', distance });
const turn = (angleDeg: number): Block => ({ id: id(), kind: 'turn', angleDeg });
const stop = (): Block => ({ id: id(), kind: 'stop' });
const forever = (body: Block[]): Block => ({ id: id(), kind: 'repeat', count: null, body });

/** Positive `side` steps around an obstacle to the left. */
const sidestep = (side: 1 | -1, distance: number): Block[] => [
  turn(90 * side),
  forward(distance),
  turn(-90 * side),
];

export const EXAMPLES: { name: string; about: string; build(): Program }[] = [
  {
    name: 'Avoid to the left',
    about: 'Creep forward; step left around anything seen.',
    build: () => [
      forever([
        {
          id: id(),
          kind: 'ifObstacle',
          sector: 'any',
          within: null,
          then: [stop(), ...sidestep(1, 0.9)],
          else: [forward(0.1)],
        },
      ]),
    ],
  },
  {
    name: 'Choose the free side',
    about: 'Checks the left before turning. Needs the planar scanner.',
    build: () => [
      forever([
        {
          id: id(),
          kind: 'ifObstacle',
          sector: 'ahead',
          within: 0.7,
          then: [
            stop(),
            {
              id: id(),
              kind: 'ifObstacle',
              sector: 'left',
              within: null,
              then: sidestep(-1, 1.2),
              else: sidestep(1, 1.2),
            },
          ],
          else: [forward(0.1)],
        },
      ]),
    ],
  },
  {
    name: 'Drive a square',
    about: 'Four sides and four turns, with no sensing.',
    build: () => [{ id: id(), kind: 'repeat', count: 4, body: [forward(1), turn(90)] }, stop()],
  },
];
