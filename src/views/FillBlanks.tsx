import { parseBlankAnswers } from '../../shared/blanks';
import type { Blank } from '../../shared/blanks';
import { Html } from './parts';

export function FillBlanks({ prompt, blanks, notes, onChange, disabled, showFeedback }: {
  prompt: string; blanks: Blank[]; notes?: string; onChange: (notes: string) => void;
  disabled?: boolean; showFeedback?: boolean;
}) {
  const answers = parseBlankAnswers(notes);
  const parts = prompt.split(/(\{\{blank:[a-zA-Z0-9_-]+\}\})/g);
  return <>
    <div className="doc fill-prompt">
      {parts.map((part, i) => {
        const id = /^\{\{blank:([a-zA-Z0-9_-]+)\}\}$/.exec(part)?.[1];
        const n = blanks.findIndex((blank) => blank.id === id);
        if (n < 0) return <Html key={i} md={part} inline className="blank-text" />;
        const blank = blanks[n], value = answers[blank.id];
        const selected = Number.isInteger(value) && value < blank.options.length;
        const feedback = showFeedback && Number.isInteger(blank.answer);
        const state = feedback ? value === blank.answer ? 'right' : 'wrong' : '';
        return <select key={i} className={'blank-select ' + state} aria-label={`第 ${n + 1} 空`}
          value={selected ? value : ''} disabled={disabled}
          onChange={(e) => {
            const next = { ...answers };
            if (e.target.value === '') delete next[blank.id]; else next[blank.id] = Number(e.target.value);
            onChange(JSON.stringify({ blanks: next }));
          }}>
          <option value="">[{n + 1}] 请选择…</option>
          {blank.options.map((option, j) => <option key={j} value={j}>{option}</option>)}
        </select>;
      })}
    </div>
    {showFeedback && <ol className="blank-feedback">
      {blanks.map((blank, n) => {
        if (!Number.isInteger(blank.answer)) return <li key={blank.id} className="unscored">第 {n + 1} 空：{blank.sourceIssue || '本空不计分。'}</li>;
        const correct = answers[blank.id] === blank.answer;
        return <li key={blank.id} className={correct ? 'right' : 'wrong'}>第 {n + 1} 空：{correct ? '正确' : `正确答案为 ${blank.options[blank.answer!]}`}</li>;
      })}
    </ol>}
  </>;
}
