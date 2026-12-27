export type Blank = {
  id: string;
  options: string[];
  answer?: number | null;
  sourceIssue?: string;
};

export function parseBlankAnswers(notes?: string): Record<string, number> {
  try {
    const saved = JSON.parse(notes ?? '{}');
    if (saved?.blanks && typeof saved.blanks === 'object' && !Array.isArray(saved.blanks)) {
      return Object.fromEntries(Object.entries(saved.blanks).filter((entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isInteger(entry[1]) && entry[1] >= 0));
    }
  } catch { /* An empty or invalid saved answer counts as unanswered. */ }
  return {};
}

export function gradeBlanks(blanks: Blank[], answers: Record<string, number>): 'ok' | 'half' | 'no' | null {
  const scored = blanks.filter((blank) => Number.isInteger(blank.answer));
  if (!scored.length) return null;

  const correct = scored.filter((blank) => answers[blank.id] === blank.answer).length;
  if (correct === scored.length) return 'ok';
  return correct ? 'half' : 'no';
}
