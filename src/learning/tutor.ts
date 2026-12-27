import { bodyExtents, brakingDistance, derive, effectiveRange } from '../sim/kinematics';
import { diffRobots } from '../sim/params';
import { sensorSpec } from '../sim/registry';
import { blocking, validateRobot } from '../sim/validation';
import { rad } from '../sim/geometry';
import type { Block, Mission, Program, RobotConfig } from '../sim/types';
import type { Run } from '../state/project';

/**
 * Rule-based tutor. It asks before it tells: each prompt opens with a question,
 * then a hint, then the working. Every number comes from the current design.
 */
export interface Prompt {
  id: string;
  question: string;
  hint: string;
  working: string;
}

export interface Context {
  mission: Mission;
  robot: RobotConfig;
  program: Program;
  /** Most recent finished run of this mission. */
  last: Run | undefined;
}

/**
 * Where prompts come from. The rules below are the only source today. A locally
 * trained model would implement the same function and be shown the same way.
 */
export type TutorSource = (context: Context) => Prompt[];

const m = (v: number) => `${v.toFixed(2)} m`;

function flatten(blocks: Block[]): Block[] {
  return blocks.flatMap((b) => {
    if (b.kind === 'repeat') return [b, ...flatten(b.body)];
    if (b.kind === 'ifObstacle') return [b, ...flatten(b.then), ...flatten(b.else)];
    return [b];
  });
}

export const promptsFor: TutorSource = ({ mission, robot, program, last }) => {
  const prompts: Prompt[] = [];
  const d = derive(robot);
  const blocks = flatten(program);
  const checksSensor = blocks.some((b) => b.kind === 'ifObstacle');
  const [problem] = blocking(validateRobot(robot));

  if (problem) {
    prompts.push({
      id: 'not-ready',
      question: 'This rover cannot run yet. Which requirement is not met?',
      hint: 'It needs two drives, power, and parts that fit together.',
      working: problem.message,
    });
    return prompts;
  }
  if (checksSensor && !robot.sensorFitted) {
    prompts.push({
      id: 'no-sensor',
      question: 'Your program tests for obstacles. What will that test return?',
      hint: 'Look at which components are fitted.',
      working:
        'With no range sensor there is never a return, so IF OBSTACLE always takes the “otherwise” branch.',
    });
  }
  if (!checksSensor) {
    prompts.push({
      id: 'open-loop',
      question: 'At which point does your program look at the sensor?',
      hint: 'A sensor reading has no effect until a block uses it.',
      working:
        'There is no IF OBSTACLE block, so the route is fixed before the rover starts. That only works if the path is clear and the heading holds.',
    });
  }
  if (d.turnRadius !== null) {
    const travel = 3;
    const R = Math.abs(d.turnRadius);
    const offset = R * (1 - Math.cos(Math.min(Math.PI, travel / R)));
    prompts.push({
      id: 'mismatch',
      question: `The motors are set to ${robot.leftRpm} and ${robot.rightRpm} RPM. Where will the rover be after driving ${travel} m “straight”?`,
      hint: 'The faster wheel covers more ground, so the path is an arc.',
      working: `R = b (v_L + v_R) / (2 (v_R − v_L)) = ${m(R)}. After ${travel} m the sideways offset is R (1 − cos(${travel}/R)) = ${m(offset)} to the ${d.turnRadius > 0 ? 'left' : 'right'}.`,
    });
  }
  if (checksSensor && d.bumperMargin !== null) {
    const widest = Math.min(90, sensorSpec(robot.sensor).beams.at(-1)!);
    // Longest drive the program commits to before it can check again.
    const step = Math.max(
      0,
      ...blocks.flatMap((b) =>
        b.kind === 'ifObstacle' ? b.else.map((e) => (e.kind === 'forward' ? e.distance : 0)) : [],
      ),
    );
    if (d.braking + step > d.bumperMargin) {
      const slower = brakingDistance(d.speed / 2, d.brake);
      prompts.push({
        id: 'stopping',
        question: 'When the sensor first sees an obstacle, is there still room to stop?',
        hint: 'Compare the stopping distance with the sensor reach past the bumper. The rover can also drive one more step before it checks.',
        working: `Needs up to ${m(d.braking)} + ${m(step)} = ${m(d.braking + step)}; has ${m(d.bumperMargin)}. Halving speed cuts the stopping distance to ${m(slower)}, because it depends on v².`,
      });
    } else if (widest > 0 && d.bumperMargin > 2 * (d.braking + step) && robot.sensorYawDeg === 0) {
      const reach = effectiveRange(robot) * Math.sin(rad(widest));
      prompts.push({
        id: 'over-range',
        question: 'Could the sensor react to something the rover would have missed anyway?',
        hint: `The outer beams point ${widest}° to each side.`,
        working: `At full range the outer beams reach ${m(reach)} sideways. The body only needs ${m(bodyExtents(robot).halfWidth)}. Anything between the two triggers a needless detour.`,
      });
    }
    const lowest = mission.obstacles.reduce((a, b) => (b.height < a.height ? b : a));
    if (lowest.height < robot.sensorHeight) {
      prompts.push({
        id: 'height',
        question: 'Can the sensor see every obstacle in this arena?',
        hint: 'Every beam travels in one horizontal plane.',
        working: `The mount is ${m(robot.sensorHeight)} high. ${lowest.label} is ${m(lowest.height)} tall, so the beams pass over it.`,
      });
    }
  }
  if (last) {
    const changes = diffRobots(last.robot, robot).length;
    const edited = JSON.stringify(last.program) !== JSON.stringify(program);
    if (changes + Number(edited) > 1) {
      prompts.push({
        id: 'one-variable',
        question: `If the next result differs from run ${last.n}, how will you know which change did it?`,
        hint: 'Controlled experiments change one variable at a time.',
        working: `${changes} configuration ${changes === 1 ? 'value' : 'values'}${edited ? ' and the program' : ''} differ from run ${last.n}. Undo all but one to isolate its effect.`,
      });
    }
  }
  if (prompts.length === 0) {
    prompts.push({
      id: 'margin',
      question: 'How far is this design from failing?',
      hint: 'Pick the parameter you think is most critical and push it until the mission fails.',
      working: `Stopping distance is now ${m(d.braking)} at ${d.speed.toFixed(2)} m/s with ${d.mass.toFixed(1)} kg. It grows with v² and with mass.`,
    });
  }
  return prompts;
};
