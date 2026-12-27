import { create } from 'zustand';

/** Panel sizes and which tabs are open. Remembered per browser, not per project. */
interface Layout {
  left: number;
  right: number;
  leftOpen: boolean;
  rightOpen: boolean;
  rightTab: 'inspector' | 'learn';
  learnTab: 'coach' | 'experiments' | 'checks' | 'concepts';
  set(change: Partial<Omit<Layout, 'set'>>): void;
}

const KEY = 'robotforge.layout.v1';
export const PANEL = { min: 280, max: 560 };

function saved(): Partial<Layout> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Layout>;
    const width = (x: unknown) =>
      typeof x === 'number' && x >= PANEL.min && x <= PANEL.max ? x : undefined;
    const [left, right] = [width(v.left), width(v.right)];
    return { ...(left && { left }), ...(right && { right }) };
  } catch (error) {
    console.warn('Saved layout ignored.', error);
    return {};
  }
}

export const useLayout = create<Layout>()((set, get) => ({
  left: 360,
  right: 348,
  leftOpen: true,
  rightOpen: true,
  rightTab: 'inspector',
  learnTab: 'coach',
  ...saved(),
  set: (change) => {
    set(change);
    if (change.left === undefined && change.right === undefined) return;
    const { left, right } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ left, right }));
    } catch (error) {
      console.warn('Layout was not saved.', error);
    }
  },
}));
