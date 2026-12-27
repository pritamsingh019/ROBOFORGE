import { useState } from 'react';
import { promptsFor } from '../learning/tutor';
import { getMission } from '../sim/missions';
import { useLab } from '../state/store';

/** Shows one question at a time; the learner chooses how much help to take. */
export function Tutor() {
  const mission = getMission(useLab((s) => s.missionId));
  const robot = useLab((s) => s.robot);
  const program = useLab((s) => s.program);
  const last = useLab((s) => s.runs.findLast((r) => r.missionId === s.missionId));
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
        Tutor
        {prompts.length > 1 && (
          <button
            className="link"
            onClick={() => show(prompts[(index + 1) % prompts.length]!.id, 0)}
          >
            Next question ({index + 1} of {prompts.length})
          </button>
        )}
      </h2>
      <p className="question">{prompt.question}</p>
      {depth >= 1 && <p>{prompt.hint}</p>}
      {depth >= 2 && <p className="working">{prompt.working}</p>}
      {depth < 2 && (
        <button onClick={() => show(prompt.id, depth + 1)}>
          {depth === 0 ? 'Give me a hint' : 'Show the working'}
        </button>
      )}
    </section>
  );
}
