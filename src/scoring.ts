import { checkFirst } from '../shared/quality';
import type { QData, Question, Records } from './types';

export const rate = (a: number, b: number) => b ? Number((100 * a / b).toFixed(1)) + '%' : '—';

// 可以自动判分的题：单选、多选，或所有空都有答案的下拉填空
export function objective(d: QData) {
  if (checkFirst(d)) return false;
  if (d.blanks?.length) return d.blanks.every((b) => Number.isInteger(b.answer));
  return !!d.options?.length && !!d.answer?.length && d.answer.every((k) => Number.isInteger(k) && k >= 0 && k < d.options!.length);
}

export function scoreNote(qs: Question[], rec: Records | undefined) {
  const answered = qs.filter((q) => rec?.latest[q.id]);
  if (!answered.length) return '';
  const included = answered.filter((q) => objective(q.data));
  const right = included.filter((q) => rec?.latest[q.id].r === 'ok').length;
  return included.length ? ` · 客观题对 ${right}/${included.length}` : ' · 自评或待核对';
}
