import { useRef, useState } from 'react';
import { currentProject, useLab } from '../state/store';
import { exportProject, runsToCsv } from '../state/project';
import { blocking, validateAll } from '../sim/validation';
import { Dialog, IconButton, download, fileName } from './common';
import { Icon, Logo } from './icons';

export function TopBar() {
  const name = useLab((s) => s.projects.find((p) => p.id === s.projectId)!.name);
  const mission = useLab((s) => s.mission.name);
  const canUndo = useLab((s) => s.past.length > 0);
  const canRedo = useLab((s) => s.future.length > 0);
  const { undo, redo } = useLab.getState();
  const [open, setOpen] = useState(false);
  return (
    <header className="topbar">
      <span className="brand">
        <Logo />
        ROBOTFORGE
      </span>
      <button className="project-button" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span>
          <strong>{name}</strong>
          <small>{mission}</small>
        </span>
        <Icon name="chevron" size={16} />
      </button>
      <span className="tools">
        <IconButton icon="undo" label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo} />
        <IconButton icon="redo" label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo} />
      </span>
      <RunControl />
      {open && <Projects onClose={() => setOpen(false)} />}
    </header>
  );
}

function RunControl() {
  const status = useLab((s) => s.status);
  const cursor = useLab((s) => (s.status === 'finished' ? 0 : s.cursor));
  const blocked = useLab((s) => blocking(validateAll(s.robot, s.program, s.mission))[0]?.message);
  const { run, abort } = useLab.getState();
  if (status === 'running' || status === 'paused') {
    return (
      <span className="run-control">
        <output className={`live-chip ${status}`}>
          {status === 'running' ? 'Recording' : 'Paused'} {cursor.toFixed(1)} s
        </output>
        <button onClick={abort}>
          <Icon name="stop" size={16} /> Abort run
        </button>
      </span>
    );
  }
  return (
    <span className="run-control">
      <button className="primary" disabled={blocked !== undefined} title={blocked} onClick={run}>
        <Icon name="play" size={16} /> Run experiment
      </button>
    </span>
  );
}

function Projects({ onClose }: { onClose(): void }) {
  const projects = useLab((s) => s.projects);
  const projectId = useLab((s) => s.projectId);
  const runs = useLab((s) => s.runs);
  const lab = useLab.getState();
  const active = projects.find((p) => p.id === projectId)!;
  const [name, setName] = useState(active.name);
  const [deleting, setDeleting] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const rename = () => name.trim() && lab.renameProject(name.trim());

  return (
    <Dialog title="Projects" onClose={onClose}>
      <section>
        <label className="stacked">
          Current project name
          <input
            className="text"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => e.key === 'Enter' && rename()}
          />
        </label>
        <div className="actions inline">
          <button
            onClick={() => {
              const p = currentProject(useLab.getState());
              download(`${fileName(p.name)}.robotforge.json`, exportProject(p), 'application/json');
            }}
          >
            Export project
          </button>
          <button
            disabled={runs.length === 0}
            onClick={() =>
              download(`${fileName(active.name)}-runs.csv`, runsToCsv(runs), 'text/csv')
            }
          >
            Export runs as CSV
          </button>
          <button
            onClick={() => {
              lab.duplicateProject();
              onClose();
            }}
          >
            Duplicate
          </button>
        </div>
      </section>
      <section>
        <h3>All projects</h3>
        <ul className="project-list">
          {projects.map((p) => (
            <li key={p.id} className={p.id === projectId ? 'active' : ''}>
              <button
                className="plain"
                disabled={p.id === projectId}
                onClick={() => {
                  lab.openProject(p.id);
                  onClose();
                }}
              >
                <strong>{p.name}</strong>
                <span>
                  {p.id === projectId
                    ? `Open now, ${runs.length} runs`
                    : `${p.mission.name}, ${p.runs.length} runs`}
                </span>
              </button>
              {deleting === p.id ? (
                <button
                  className="danger"
                  onClick={() => {
                    lab.deleteProject(p.id);
                    setDeleting(null);
                    if (p.id === projectId) onClose();
                  }}
                >
                  Delete for good
                </button>
              ) : (
                <IconButton
                  icon="trash"
                  label={`Delete ${p.name}`}
                  onClick={() => setDeleting(p.id)}
                />
              )}
            </li>
          ))}
        </ul>
        <div className="actions inline">
          <button
            className="primary"
            onClick={() => {
              lab.createProject(`Project ${projects.length + 1}`);
              onClose();
            }}
          >
            New project
          </button>
          <button onClick={() => file.current!.click()}>Import project</button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Project file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 5_000_000) lab.notify('The file is too large to be a project.', 'bad');
              else
                f.text().then(lab.importFile, () =>
                  lab.notify('The file could not be read.', 'bad'),
                );
              onClose();
            }}
          />
        </div>
        <p className="muted">
          Projects are stored in this browser only. Export one to back it up or move it.
        </p>
      </section>
    </Dialog>
  );
}
