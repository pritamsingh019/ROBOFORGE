/** Icon set drawn on a 20-unit grid with a constant stroke. */
const PATHS = {
  design: 'M3 17l1-4L13.5 3.5l3 3L7 16l-4 1zM11.5 5.5l3 3',
  construct: 'M10 2.5l6.5 3.7v7.6L10 17.5l-6.5-3.7V6.2zM3.5 6.2L10 10l6.5-3.8M10 10v7.5',
  program: 'M4 4h8v3.5H4zM8 8.500v3M8 11.500h8V15H8zM4 7.500V13h4',
  predict: 'M3 16c4 0 4-9 8-9M11 7l-3-1.500M11 7l-2.500 2.500M14 4h3v3M14 11h3v3',
  simulate: 'M6 3.500l10 6.500-10 6.500z',
  investigate:
    'M8.500 14a5.500 5.500 0 100-11 5.500 5.500 0 000 11zM12.500 12.500L17 17M6 8.500h1.500l1-2 1 4 1-2h1',
  optimize: 'M3 5h6M13 5h4M11 3v4M3 10h2M9 10h8M7 8v4M3 15h9M16 15h1M14 13v4',
  chassis: 'M3 7h14v6H3zM6 7v6M14 7v6',
  drivetrain:
    'M10 17a7 7 0 100-14 7 7 0 000 14zM10 12.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM10 3v4.500M10 12.500V17M3 10h4.500M12.500 10H17',
  battery: 'M3 6h12v8H3zM15 8.500h2v3h-2M10 7.500l-2.500 3h3L8 13',
  sensor: 'M4 10h.01M7 6.500a5 5 0 010 7M10 4.500a8 8 0 010 11M13 2.500a11 11 0 010 15',
  payload: 'M4 6h12v10H4zM4 9.500h12M8 6v10M12 6v10M7 3.500h6V6H7z',
  undo: 'M7 4L3.500 7.500 7 11M3.500 7.500H12a4.500 4.500 0 010 9H8',
  redo: 'M13 4l3.500 3.500L13 11M16.500 7.500H8a4.500 4.500 0 000 9h4',
  play: 'M6 3.500l10 6.500-10 6.500z',
  pause: 'M6.500 4v12M13.500 4v12',
  stop: 'M5 5h10v10H5z',
  step: 'M5 4l7 6-7 6zM15 4v12',
  replay: 'M4 10a6 6 0 106-6H6M8.500 1.500L6 4l2.500 2.500',
  chevron: 'M5 7.500l5 5 5-5',
  close: 'M5 5l10 10M15 5L5 15',
  check: 'M4 10.500l4 4 8-9',
  warning: 'M10 3l7.500 13.500h-15zM10 8v4M10 14.300v.01',
  error: 'M10 17.500a7.500 7.500 0 100-15 7.500 7.500 0 000 15zM10 6v5M10 13.800v.01',
  learn:
    'M2.500 7L10 3.500 17.500 7 10 10.500zM5.500 8.500V13c2.500 2 6.500 2 9 0V8.500M17.500 7v5',
  inspector: 'M3 5h14M3 10h14M3 15h14M7 3.500v3M13 8.500v3M9 13.500v3',
  up: 'M10 16V4M5.500 8.500L10 4l4.500 4.500',
  down: 'M10 4v12M5.500 11.500L10 16l4.500-4.500',
  trash: 'M4 6h12M8 6V4h4v2M5.500 6l.700 10.500h7.600L14.500 6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Mark: a wheel and its drive arc inside a chassis corner. */
export function Logo() {
  return (
    <svg className="logo" width="26" height="26" viewBox="0 0 32 32" aria-hidden>
      <path d="M4 20V6a2 2 0 012-2h14" />
      <path d="M28 12v14a2 2 0 01-2 2H12" />
      <circle cx="16" cy="16" r="6.500" className="wheel" />
      <circle cx="16" cy="16" r="1.800" className="hub" />
    </svg>
  );
}
