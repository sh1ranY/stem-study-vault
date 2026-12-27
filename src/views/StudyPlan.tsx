import { alignSection } from '../alignSection';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { go, hashOf, prefs, spread, stateOf, useHub } from '../store';
import type { PlanPoint, Question, Records, StudyPlan } from '../types';

import { DiscoveryPoint, PlanMaterials, type DiscoveryStep } from './PlanPoint';

type Props = { plan: StudyPlan; course: string; layout: string; unit: string; section?: string; stage?: string };

function showPoint(id: string, scroll: boolean) {
  const details = document.getElementById('plan-point-' + id);
  if (!(details instanceof HTMLDetailsElement)) return;
  const group = details.closest<HTMLDetailsElement>('details.plan-group');
  if (group) group.open = true;
  details.open = true;
  if (scroll) details.scrollIntoView({ block: 'center' });
}

const sampleVariants = new Set(['l20-q08', 'l21-q01', 'l27-q08', 'l13-q06', 'l24-q24', 'l12-q15'].map((id) => 'comp201-' + id));

function diagnosticSet(plan: StudyPlan, bank: Question[], saved: Records, local?: Records) {
  const vetted = new Set(plan.groups.flatMap((group) => group.points.flatMap((point) => point.discovery
    ? [...(point.questions ?? []), point.discovery.first, point.discovery.transfer] : [])));
  const eligible = bank.filter((q) => {
    if (saved.latest[q.id] || local?.latest[q.id] || sampleVariants.has(q.id)) return false;
    if (/(?:^|-)(?:sample|mock|official|exam)(?:-|$)/i.test(q.id)) return false;
    const source = [q.data.source, q.data.title, q.data.prompt].join(' ')
      .replace(/非官方\s*(?:样[题卷]|(?:A\s*\/\s*B|[AB])\s*样[题卷])|\bunofficial sample(?: (?:papers?|questions?))?/gi, '');
    return !/样[题卷]|\bsample\s+(?:paper|questions?|[ab]\b)|\bofficial\s+(?:sample|exam)|\b[ab][ -]?q\s*\d+|exam_examplesv1|example_questions_2/i.test(source);
  });
  const selected = spread(eligible.filter((q) => vetted.has(q.id)), 10);
  return selected.concat(spread(eligible.filter((q) => !vetted.has(q.id)), 10 - selected.length));
}

export function StudyPlanView({ plan, course, layout, unit, section, stage }: Props) {
  const { data, records, startSession, toast } = useHub();
  const [checked, setChecked] = useState(() => new Set(plan.checked));
  const [saving, setSaving] = useState<Set<string>>(() => new Set());
  const key = 'plan-last-' + [course, layout, unit].join('-');
  const syncKey = 'plan-sync-' + [course, layout, unit].join('-');
  const [last, setLast] = useState(() => prefs.get(key, ''));
  const all = plan.groups.flatMap((group) => group.points);
  const pending = all.find((point) => !checked.has(point.id));
  const count = all.filter((point) => checked.has(point.id)).length;
  const initial = useRef(pending?.id);
  const changes = useRef(0);
  const drawing = useRef(false);
  const rec = records[course];
  const questions = data[course];

  useEffect(() => {
    const id = section || initial.current;
    if (!id) return;
    showPoint(id, false);
    const point = document.getElementById('plan-point-' + id);
    if (section && point) return alignSection(point, 'center');
  }, [section]);

  // A plan may stay open while the same checklist is updated in a different tab or device.
  useEffect(() => {
    let request = 0, timer = 0;
    const refresh = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      const latest = ++request;
      timer = window.setTimeout(async () => {
        const revision = changes.current;
        try {
          const fresh = await api.unit(course, layout, unit);
          if (request === latest && revision === changes.current && fresh.studyPlan) setChecked(new Set(fresh.studyPlan.checked));
        } catch (error) { if (request === latest) toast('未能同步最近的学习进度。' + (error as Error).message); }
      }, 30);
    };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    const changed = (event: StorageEvent) => { if (event.key === 'hub-' + syncKey) refresh(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restored);
    window.addEventListener('storage', changed);
    return () => {
      request++;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('storage', changed);
    };
  }, [course, layout, unit, syncKey, toast]);

  const remember = (id: string) => { setLast(id); prefs.set(key, id); };
  const toggle = async (point: PlanPoint, on: boolean) => {
    changes.current++;
    setSaving((prev) => new Set(prev).add(point.id));
    remember(point.id);
    try {
      const result = await api.planProgress(course, layout, unit, point.id, on);
      prefs.set(syncKey, { point: point.id, time: Date.now(), checked: result.checked });
      setChecked((prev) => {
        const copy = new Set(prev);
        if (result.checked) copy.add(point.id); else copy.delete(point.id);
        return copy;
      });
    } catch (error) { toast('进度未保存，点选可重试。' + (error as Error).message); }
    finally { setSaving((prev) => { const copy = new Set(prev); copy.delete(point.id); return copy; }); }
  };
  const practice = async (point: PlanPoint, ids?: string[], step?: DiscoveryStep) => {
    let qs: Question[];
    const mix = step === 'discovery10';
    if (mix) {
      if (drawing.current) return;
      drawing.current = true;
      const from = location.hash;
      try {
        const saved = await api.records(course);
        if (location.hash !== from) return;
        qs = diagnosticSet(plan, questions.questions, saved, rec);
      } catch {
        toast('未能读取最新作答记录，请再点一次抽练。'); return;
      } finally { drawing.current = false; }
    } else {
      qs = ids ? ids.map((id) => questions.by[id])
        : spread(questions.questions.filter((q) => stateOf(rec, q.id) === 'new'), 10);
    }
    if (qs.some((question) => !question)) { toast('清单中的题目已不在题库中'); return; }
    if (!qs.length) { toast(mix ? '可用于这次抽练的日常题都已做过' : '这门课的题目都已做过'); return; }
    remember(point.id);
    const label = mix ? '未做题 · 混合自测' : step ? (step === 'transfer' ? '迁移题' : '练习题') : ids ? point.title : '未做题 · 跨讲抽练';
    const back = { view: 'unit' as const, course, layout, unit, section: point.id, stage: mix ? undefined : step };
    if (step && (section !== point.id || (!mix && !stage))) {
      history.replaceState(history.state, '', hashOf(back));
    }
    startSession(course, qs, label, back, 0, '回到复习计划', mix ? 'set' : !!step);
  };

  return (
    <section className="study-plan" aria-label="复习计划">
      <div className="plan-overview">
        <div><h2>知识点清单</h2><p aria-live="polite">已掌握 {count} / {all.length} 项</p></div>
        <div className="actions">
          {pending && <button className="primary" onClick={() => showPoint(pending.id, true)}>学习下一项</button>}
          {last && last !== pending?.id && all.some((p) => p.id === last) &&
            <button onClick={() => showPoint(last, true)}>回到上次学习</button>}
        </div>
      </div>
      {plan.groups.map((group) => {
        const groupDone = group.points.filter((point) => checked.has(point.id)).length;
        return <details className="plan-group" key={group.id}>
          <summary><h3>{group.title}</h3><span>{groupDone} / {group.points.length}</span></summary>
          {group.description && <p className="plan-description">{group.description}</p>}
          {group.points.map((point) => {
            const props = {
              point, course, data: questions, records: rec, remember: () => remember(point.id),
              practice: (ids?: string[], step?: DiscoveryStep) => practice(point, ids, step),
            };
            return <div className="plan-row" key={point.id}>
            <label className="plan-check" title="达到验收标准后勾选">
              <input type="checkbox" checked={checked.has(point.id)} disabled={saving.has(point.id)}
                aria-label={'已掌握 · ' + point.title} onChange={(event) => void toggle(point, event.target.checked)} />
            </label>
            <details className="plan-point" id={'plan-point-' + point.id}>
              <summary onClick={() => remember(point.id)}><h4>{point.title}</h4><span>{point.minutes} 分钟</span></summary>
              <div className="plan-body">
                {point.discovery ? <DiscoveryPoint {...props} discovery={point.discovery}
                  stage={section === point.id ? stage : undefined}
                  navigate={(nextStage) => {
                    remember(point.id);
                    go({ view: 'unit', course, layout, unit, section: point.id, stage: nextStage });
                  }} /> : <PlanMaterials {...props} />}
              </div>
            </details>
          </div>; })}
        </details>;
      })}
    </section>
  );
}
