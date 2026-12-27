import { useState } from 'react';
import { CHECKS, type Check } from '../learning/checks';
import { CONCEPTS } from '../learning/concepts';
import { EXPERIMENTS } from '../learning/experiments';
import { objectivesFor } from '../learning/progress';
import { promptsFor } from '../learning/tutor';
import { useLab } from '../state/store';
import { Segmented } from './common';
import { Icon } from './icons';
import { useLayout } from './layout';

export function Learn() {
  const tab = useLayout((s) => s.learnTab);
  const set = useLayout((s) => s.set);
  return (
    <>
      <Segmented
        wide
        label="Learning"
        value={tab}
        options={[
          { value: 'coach', label: 'Coach' },
          { value: 'experiments', label: 'Guided' },
          { value: 'checks', label: 'Quiz' },
          { value: 'concepts', label: 'Concepts' },
        ]}
        onChange={(learnTab) => set({ learnTab })}
      />
      {tab === 'coach' && (
        <>
          <Tutor />
          <Objectives />
        </>
      )}
      {tab === 'experiments' && <Experiments />}
      {tab === 'checks' && <Checks />}
      {tab === 'concepts' && <Concepts />}
    </>
  );
}

/** Shows one question at a time; the learner chooses how much help to take. */
function Tutor() {
  const mission = useLab((s) => s.mission);
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const last = useLab((s) => s.runs.findLast((r) => r.mission.id === s.mission.id));
  const [chosen, setChosen] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);

  const prompts = promptsFor({ mission, robot, program, last });
  const index = Math.max(
    0,
    prompts.findIndex((p) => p.id === chosen),
  );
  const prompt = prompts[index]!;
  const depth = prompt.id === chosen ? revealed : 0;
  const show = (id: string, level: number) => {
    setChosen(id);
    setRevealed(level);
  };

  return (
    <section className="tutor">
      <h2>
        About your design
        {prompts.length > 1 && (
          <small>
            Question {index + 1} of {prompts.length}
          </small>
        )}
      </h2>
      <p className="question">{prompt.question}</p>
      {depth >= 1 && <p>{prompt.hint}</p>}
      {depth >= 2 && <p className="working">{prompt.working}</p>}
      <div className="actions inline">
        {depth < 2 && (
          <button onClick={() => show(prompt.id, depth + 1)}>
            {depth === 0 ? 'Give me a hint' : 'Show the working'}
          </button>
        )}
        {prompts.length > 1 && (
          <button onClick={() => show(prompts[(index + 1) % prompts.length]!.id, 0)}>
            Next question
          </button>
        )}
      </div>
      <p className="muted">
        The coach follows fixed engineering rules applied to your current design. It is not an AI
        model.
      </p>
    </section>
  );
}

function Objectives() {
  const mission = useLab((s) => s.mission);
  const runs = useLab((s) => s.runs);
  return (
    <section>
      <h2>Objectives for {mission.name}</h2>
      <Ticks items={objectivesFor(mission.id, runs)} />
    </section>
  );
}

function Ticks({ items }: { items: { id: string; label: string; done: boolean }[] }) {
  return (
    <ul className="objectives">
      {items.map((o) => (
        <li key={o.id} className={o.done ? 'done' : ''}>
          <i aria-hidden>{o.done && <Icon name="check" size={13} />}</i>
          <span>
            {o.label}
            {o.done && <span className="sr"> (done)</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Experiments() {
  const runs = useLab((s) => s.runs);
  const setUp = useLab((s) => s.setUp);
  const [open, setOpen] = useState(EXPERIMENTS[0]!.id);
  return (
    <section>
      {EXPERIMENTS.map((e) => {
        const steps = e.steps.map((s, i) => ({
          id: String(i),
          label: s.text,
          done: s.done(runs),
        }));
        const complete = steps.every((s) => s.done);
        return (
          <details key={e.id} open={open === e.id}>
            <summary
              onClick={(ev) => {
                ev.preventDefault();
                setOpen(open === e.id ? '' : e.id);
              }}
            >
              {e.title}
              <small>
                {steps.filter((s) => s.done).length} of {steps.length}
              </small>
            </summary>
            <p className="question">{e.question}</p>
            <Ticks items={steps} />
            {complete ? (
              <p className="working">{e.conclusion}</p>
            ) : (
              <button
                onClick={() => {
                  const { draft, stage } = e.setup();
                  setUp(draft, stage);
                }}
              >
                Set up this experiment
              </button>
            )}
          </details>
        );
      })}
      <p className="muted">
        Setting up replaces the current rover and program. Undo restores them.
      </p>
    </section>
  );
}

function Checks() {
  const passed = useLab((s) => s.passedChecks);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      CHECKS.findIndex((c) => !passed.includes(c.id)),
    ),
  );
  const check = CHECKS[index]!;
  return (
    <section>
      <h2>
        Question {index + 1}
        <small>
          {passed.filter((id) => CHECKS.some((c) => c.id === id)).length} of {CHECKS.length}{' '}
          answered correctly
        </small>
      </h2>
      <Question key={check.id} check={check} />
      <div className="actions inline">
        <button onClick={() => setIndex((index + 1) % CHECKS.length)}>Next question</button>
      </div>
    </section>
  );
}

function Question({ check }: { check: Check }) {
  const passCheck = useLab((s) => s.passCheck);
  const [picked, setPicked] = useState<number | null>(null);
  const right = picked === check.answer;
  return (
    <>
      <p className="question">{check.question}</p>
      <div className="choices" role="radiogroup" aria-label="Answers">
        {check.options.map((o, i) => (
          <button
            key={o}
            role="radio"
            aria-checked={picked === i}
            className={picked === i ? (right ? 'correct' : 'wrong') : ''}
            onClick={() => {
              setPicked(i);
              if (i === check.answer) passCheck(check.id);
            }}
          >
            {o}
          </button>
        ))}
      </div>
      <div role="status">
        {picked !== null &&
          (right ? (
            <p className="working">
              <strong className="good">Correct.</strong> {check.explanation}
            </p>
          ) : (
            <p className="working">
              <strong className="bad">Not quite.</strong> See “
              {CONCEPTS.find((c) => c.id === check.concept)!.title}” under Concepts, then try again.
            </p>
          ))}
      </div>
    </>
  );
}

function Concepts() {
  const code = useLab((s) => s.runs.find((r) => r.id === s.activeRunId)?.code);
  // The idea behind the open run's finding comes first.
  const relevant = CONCEPTS.find((c) => code && c.related.includes(code));
  const list = relevant ? [relevant, ...CONCEPTS.filter((c) => c !== relevant)] : CONCEPTS;
  return (
    <section>
      {list.map((c) => (
        <details key={c.id} open={c === relevant}>
          <summary>
            {c.title}
            {c === relevant && <small>Explains this run</small>}
          </summary>
          <p>{c.text}</p>
          <code>{c.formula}</code>
          <p className="muted">In this simulator: {c.limits}</p>
        </details>
      ))}
    </section>
  );
}
