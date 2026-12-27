import { useEffect, useRef } from 'react';
import { Icon, type IconName } from './icons';

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Segmented<T extends string>(p: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  wide?: boolean;
  onChange(value: T): void;
}) {
  return (
    <div className={`segmented${p.wide ? ' wide' : ''}`} role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button
          key={o.value}
          aria-pressed={p.value === o.value}
          onClick={() => p.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton(p: {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      className="icon-button"
      aria-label={p.label}
      title={p.label}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      <Icon name={p.icon} />
    </button>
  );
}

/** Modal dialog on the native element, which handles focus and Escape. */
export function Dialog(p: { title: string; onClose(): void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={p.onClose} aria-label={p.title}>
      <header>
        <h2>{p.title}</h2>
        <IconButton icon="close" label="Close" onClick={p.onClose} />
      </header>
      {p.children}
    </dialog>
  );
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // Revoking at once can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fileName = (name: string): string =>
  name
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'robotforge';
