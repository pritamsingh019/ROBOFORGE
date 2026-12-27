import type { Frame } from '../sim/types';

/** Last recorded frame at or before time t. */
export function frameAt(frames: Frame[], t: number): Frame {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid]!.t <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo]!;
}
