import { useState } from 'react';
import type { Library } from '../state/persistence';
import { useLab } from '../state/store';
import { IconButton } from './common';

/** Save the current item under a name and reuse saved ones in any project. */
export function LibrarySection({ kind, title }: { kind: keyof Library; title: string }) {
  const items = useLab((s) => s.library[kind]);
  const { saveToLibrary, loadFromLibrary, removeFromLibrary } = useLab.getState();
  const [name, setName] = useState('');
  const what = { robots: 'rover', programs: 'program', arenas: 'arena' }[kind];
  const exists = items.some((i) => i.name === name.trim());
  return (
    <section>
      <h2>{title}</h2>
      {items.length > 0 && (
        <ul className="library">
          {items.map((item, i) => (
            <li key={item.name}>
              <span>{item.name}</span>
              <button onClick={() => loadFromLibrary(kind, i)}>Load</button>
              <IconButton
                icon="trash"
                label={`Delete saved ${what} ${item.name}`}
                onClick={() => removeFromLibrary(kind, i)}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="save-as"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          saveToLibrary(kind, name.trim());
          setName('');
        }}
      >
        <input
          className="text"
          aria-label={`Name for this ${what}`}
          placeholder={`Name this ${what}`}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button disabled={!name.trim()}>{exists ? 'Replace' : 'Save'}</button>
      </form>
    </section>
  );
}
