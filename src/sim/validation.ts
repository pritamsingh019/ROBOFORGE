import type { Block, Mission, Program, RobotConfig, Sector } from './types';
import { polysOverlap, rad } from './geometry';
import { PLATFORM, driveModel, effectiveRange, footprint, toRpm } from './kinematics';
import { batterySpec, chassisSpec, motorSpec, sensorSpec } from './registry';

export interface Issue {
  /** Errors prevent a run; warnings do not. */
  level: 'error' | 'warning';
  part: 'drivetrain' | 'chassis' | 'sensor' | 'payload' | 'battery' | 'program' | 'arena';
  message: string;
  blockId?: string;
}

/** Component compatibility and design checks. */
export function validateRobot(c: RobotConfig): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], part: Issue['part'], message: string) =>
    issues.push({ level, part, message });
  if (!c.leftDriveFitted) add('error', 'drivetrain', 'Fit the left drive module.');
  if (!c.rightDriveFitted) add('error', 'drivetrain', 'Fit the right drive module.');
  if (!c.batteryFitted) add('error', 'battery', 'Fit a battery.');
  const motor = motorSpec(c.motor);
  const battery = batterySpec(c.battery);
  if (battery.voltage > motor.maxVoltage) {
    add(
      'error',
      'battery',
      `${battery.name} exceeds the ${motor.maxVoltage} V limit of the ${motor.name.toLowerCase()}.`,
    );
  }
  const inner = c.wheelbase - PLATFORM.wheelWidth;
  if (inner < c.chassisWidth - 1e-9) {
    const need = Math.ceil((c.chassisWidth + PLATFORM.wheelWidth) * 100) * 10;
    add(
      'error',
      'drivetrain',
      `Wheels overlap the chassis. Use a wheelbase of at least ${need} mm.`,
    );
  }
  if (c.payloadFitted && c.payloadMount === 'front' && !chassisSpec(c.chassis).frontRack) {
    add('error', 'payload', 'The round chassis has no front rack. Mount the payload on the deck.');
  }
  const drive = driveModel(c);
  if (drive.topSpeed === 0 || drive.accelAt(0) <= 0) {
    add('error', 'drivetrain', 'The motors cannot move this mass. Reduce mass or wheel diameter.');
  } else {
    const top = Math.floor(toRpm(drive.topSpeed, c.wheelDiameter));
    if (Math.max(c.leftRpm, c.rightRpm) > top) {
      add(
        'warning',
        'drivetrain',
        `Under load these motors reach ${top} RPM, below the speed you set.`,
      );
    }
  }
  if (!c.sensorFitted) add('warning', 'sensor', 'No sensor: the rover will drive blind.');
  else if (c.sensorRange > sensorSpec(c.sensor).maxRange) {
    add('warning', 'sensor', `This sensor reaches ${sensorSpec(c.sensor).maxRange} m at most.`);
  }
  return issues;
}

const SECTORS: Record<Sector, (angle: number) => boolean> = {
  any: () => true,
  left: (a) => a > 25 && a <= 115,
  ahead: (a) => Math.abs(a) <= 25,
  right: (a) => a < -25 && a >= -115,
};

/** Whether a beam at `angle` degrees from straight ahead lies in a sector. */
export const inSector = (sector: Sector, angle: number): boolean => SECTORS[sector](angle);

const isControl = (b: Block) => b.kind === 'ifObstacle' || b.kind === 'repeat';

function moves(blocks: Block[]): boolean {
  return blocks.some((b) => {
    if (b.kind === 'repeat') return moves(b.body);
    if (b.kind === 'ifObstacle') return moves(b.then) || moves(b.else);
    return b.kind === 'forward' || b.kind === 'reverse';
  });
}

export function validateProgram(program: Program, robot: RobotConfig): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], message: string, blockId?: string) =>
    issues.push({ level, part: 'program', message, ...(blockId && { blockId }) });
  if (program.length === 0) {
    add('error', 'The program is empty.');
    return issues;
  }
  if (!moves(program)) add('warning', 'Nothing in this program drives the rover.');

  const visit = (blocks: Block[]) => {
    blocks.forEach((b, i) => {
      if (b.kind === 'repeat') {
        if (b.body.length === 0) add('warning', 'This loop is empty.', b.id);
        if (b.count === null && i < blocks.length - 1) {
          add('warning', 'Blocks after an endless loop never run.', blocks[i + 1]!.id);
        }
        if (b.count === null && b.body.every(isControl) && !moves(b.body)) {
          add('warning', 'This endless loop never moves the rover.', b.id);
        }
        visit(b.body);
      }
      if (b.kind === 'ifObstacle') {
        if (b.then.length + b.else.length === 0) add('warning', 'Both branches are empty.', b.id);
        if (!robot.sensorFitted)
          add('warning', 'No sensor is fitted, so this is always false.', b.id);
        else {
          const beams = sensorSpec(robot.sensor).beams;
          if (!beams.some((a) => inSector(b.sector, a + robot.sensorYawDeg))) {
            add('warning', `No beam points ${b.sector}, so this is always false.`, b.id);
          }
          if (b.within !== null && b.within > effectiveRange(robot)) {
            add('warning', `The sensor only reaches ${effectiveRange(robot)} m.`, b.id);
          }
        }
        visit(b.then);
        visit(b.else);
      }
    });
  };
  visit(program);
  return issues;
}

export function validateMission(m: Mission, robot: RobotConfig): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string) => issues.push({ level: 'error', part: 'arena', message });
  const body = footprint(robot, m.start);
  const { x, y, radius } = m.target;
  const zone = Array.from({ length: 12 }, (_, i) => ({
    x: x + radius * 0.5 * Math.cos(rad(i * 30)),
    y: y + radius * 0.5 * Math.sin(rad(i * 30)),
  }));
  for (const o of m.obstacles) {
    if (polysOverlap(body, o.poly)) add(`${o.label} overlaps the start position.`);
    if (polysOverlap(zone, o.poly)) add(`${o.label} covers the beacon.`);
  }
  if (Math.hypot(m.start.x - x, m.start.y - y) <= radius)
    add('The rover starts inside the target zone.');
  return issues;
}

export function validateAll(robot: RobotConfig, program: Program, mission: Mission): Issue[] {
  return [
    ...validateRobot(robot),
    ...validateProgram(program, robot),
    ...validateMission(mission, robot),
  ];
}

export const blocking = (issues: Issue[]): Issue[] => issues.filter((i) => i.level === 'error');
