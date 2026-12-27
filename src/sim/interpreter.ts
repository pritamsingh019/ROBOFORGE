import type { Sector, Block, BlockKind, Program, RobotConfig } from './types';
import { PLATFORM, wheelSpeed } from './kinematics';
import { rad } from './geometry';

/** What the controller can observe. Nothing here reveals the true pose. */
export interface ControllerInput {
  dt: number;
  vl: number;
  vr: number;
  /** Accumulated wheel travel from the encoders, m. */
  encL: number;
  encR: number;
  /** Closest sensor return in a direction, or null. */
  range(sector: Sector): number | null;
  accel: number;
}

export interface WheelCommand {
  l: number;
  r: number;
}

/**
 * Anything that can drive the rover. The block interpreter is the only
 * implementation today; a different language or remote controller plugs in here.
 */
export interface Controller {
  readonly activeBlockId: string | null;
  readonly finished: boolean;
  tick(input: ControllerInput): WheelCommand;
}

export type ProgramEvent =
  | { type: 'instruction'; blockId: string; kind: BlockKind }
  | { type: 'condition'; blockId: string; result: boolean; distance: number | null };

interface Scope {
  blocks: Block[];
  next: number;
  /** Further passes left after the current one; > 0 only for repeat bodies. */
  passes: number;
  /** Tick on which the current pass began. */
  since: number;
}

type Motion = Exclude<Block, { kind: 'ifObstacle' | 'repeat' }>;

interface Action {
  block: Motion;
  /** Signed encoder travel at the start of the measured motion. */
  origin: number | null;
  elapsed: number;
}

const HALT: WheelCommand = { l: 0, r: 0 };
/** Control-flow blocks take no simulated time, so bound them per tick. */
const MAX_CONTROL_OPS_PER_TICK = 256;
/** Plan decelerations slightly below the limit so the ramp can track them. */
const PROFILE_MARGIN = 0.8;
const REST = 1e-6;
const ARRIVED = 1e-4;

/** Executes a block program one tick at a time and outputs wheel commands. */
export class Interpreter implements Controller {
  private stack: Scope[];
  private now = 0;
  private action: Action | null = null;
  private lastCommand: WheelCommand = HALT;
  /** Encoder position where a drive that just completed was meant to end. */
  private handover: number | null = null;
  private readonly driveL: number;
  private readonly driveR: number;

  constructor(
    program: Program,
    private readonly robot: RobotConfig,
    private readonly emit: (e: ProgramEvent) => void,
  ) {
    this.stack = [{ blocks: program, next: 0, passes: 0, since: 0 }];
    this.driveL = wheelSpeed(robot.leftRpm, robot.wheelDiameter);
    this.driveR = wheelSpeed(robot.rightRpm, robot.wheelDiameter);
  }

  get activeBlockId(): string | null {
    return this.action?.block.id ?? null;
  }

  get finished(): boolean {
    return this.action === null && this.stack.length === 0;
  }

  tick(input: ControllerInput): WheelCommand {
    this.now++;
    for (let ops = 0; ops < MAX_CONTROL_OPS_PER_TICK; ops++) {
      if (this.action) {
        const { kind } = this.action.block;
        if (kind !== 'forward' && kind !== 'reverse') this.handover = null;
        const command = this.run(this.action, input);
        if (command) return (this.lastCommand = command);
        this.action = null;
      }
      const block = this.fetch();
      if (block === 'yield') return this.lastCommand;
      if (!block) return (this.lastCommand = HALT);
      this.begin(block, input);
    }
    return this.lastCommand;
  }

  /** Next block; `yield` when a loop pass used no time and must wait a tick. */
  private fetch(): Block | 'yield' | null {
    let scope: Scope | undefined;
    while ((scope = this.stack.at(-1))) {
      const block = scope.blocks[scope.next];
      if (block) {
        scope.next++;
        return block;
      }
      if (scope.passes > 0 && scope.blocks.length > 0) {
        if (scope.since === this.now) return 'yield';
        scope.since = this.now;
        scope.passes--;
        scope.next = 0;
      } else {
        this.stack.pop();
      }
    }
    return null;
  }

  private begin(block: Block, input: ControllerInput): void {
    if (block.kind === 'ifObstacle') {
      const distance = input.range(block.sector);
      const result = distance !== null && (block.within === null || distance <= block.within);
      this.emit({
        type: 'condition',
        blockId: block.id,
        result,
        distance: result ? distance : null,
      });
      const blocks = result ? block.then : block.else;
      this.stack.push({ blocks, next: 0, passes: 0, since: this.now });
    } else if (block.kind === 'repeat') {
      const passes = (block.count ?? Infinity) - 1;
      if (passes >= 0) this.stack.push({ blocks: block.body, next: 0, passes, since: this.now });
    } else {
      this.emit({ type: 'instruction', blockId: block.id, kind: block.kind });
      this.action = { block, origin: null, elapsed: 0 };
    }
  }

  /** Command for the current action, or null once it has completed. */
  private run(action: Action, input: ControllerInput): WheelCommand | null {
    const { block } = action;
    const atRest = Math.abs(input.vl) < REST && Math.abs(input.vr) < REST;
    switch (block.kind) {
      case 'stop':
        return atRest ? null : HALT;
      case 'wait':
        action.elapsed += input.dt;
        return action.elapsed > block.seconds + 1e-9 ? null : HALT;
      case 'turn':
        return this.turn(action, block.angleDeg, input, atRest);
      case 'forward':
        return this.drive(action, block.distance, 1, input);
      case 'reverse':
        return this.drive(action, block.distance, -1, input);
    }
  }

  private drive(a: Action, distance: number, dir: 1 | -1, i: ControllerInput) {
    const travel = (i.encL + i.encR) / 2;
    // A drive that follows another at speed starts from the planned end point,
    // so per-tick overrun does not accumulate across REPEAT passes.
    a.origin ??= this.handover ?? travel;
    this.handover = null;
    const remaining = distance - (travel - a.origin) * dir;
    if (remaining <= ARRIVED) {
      this.handover = a.origin + distance * dir;
      return null;
    }
    let scale = 1;
    // Stop on the mark when the next instruction needs a halt. When it is
    // another drive, or a condition not yet evaluated, hand over at speed.
    if (!this.continuesAfter(dir === 1 ? 'forward' : 'reverse')) {
      const cruise = (this.driveL + this.driveR) / 2;
      scale = Math.min(1, profile(remaining, i) / cruise);
    }
    return { l: this.driveL * dir * scale, r: this.driveR * dir * scale };
  }

  private turn(a: Action, angleDeg: number, i: ControllerInput, atRest: boolean) {
    const travel = (i.encR - i.encL) / 2;
    if (a.origin === null) {
      if (!atRest) return HALT;
      a.origin = travel;
    }
    const dir = Math.sign(angleDeg);
    const arc = (rad(Math.abs(angleDeg)) * this.robot.wheelbase) / 2;
    const remaining = arc - (travel - a.origin) * dir;
    // Kill residual spin before handing over, or the next drive starts curved.
    if (remaining <= ARRIVED) return atRest ? null : HALT;
    const pivot = ((this.driveL + this.driveR) / 2) * PLATFORM.turnSpeedFactor;
    const v = Math.min(pivot, profile(remaining, i)) * dir;
    return { l: -v, r: v };
  }

  /** True if execution may flow into `kind` (or an open condition) next. */
  private continuesAfter(kind: 'forward' | 'reverse'): boolean {
    for (let s = this.stack.length - 1; s >= 0; s--) {
      const scope = this.stack[s]!;
      const next = scope.blocks[scope.next] ?? (scope.passes > 0 ? scope.blocks[0] : undefined);
      if (next) return leadsInto(next, kind);
    }
    return false;
  }
}

function leadsInto(block: Block, kind: BlockKind): boolean {
  if (block.kind === 'ifObstacle') return true;
  if (block.kind === 'repeat') return !!block.body[0] && leadsInto(block.body[0], kind);
  return block.kind === kind;
}

function profile(remaining: number, i: ControllerInput): number {
  return Math.min(Math.sqrt(2 * PROFILE_MARGIN * i.accel * remaining), remaining / i.dt);
}
