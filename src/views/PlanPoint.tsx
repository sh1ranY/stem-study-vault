import { useState } from 'react';
import { stateOf } from '../store';
import type { CourseData, PlanDiscovery, PlanPoint, PlanResource, Records } from '../types';

export type DiscoveryStep = 'first' | 'retry' | 'transfer' | 'discovery10';
type PointProps = {
  course: string; point: PlanPoint; data: CourseData; records?: Records;
  remember: () => void;
  practice: (ids?: string[], step?: DiscoveryStep) => void;
};
const questionState = { ok: '已答对', no: '上次答错', half: '部分会', new: '未做' };

function Resources({ resources, course, remember, practice }: Pick<PointProps, 'course' | 'remember' | 'practice'> & { resources?: PlanResource[] }) {
  if (!resources?.length) return null;
  return <div className="plan-links">{resources.map((resource) =>
    resource.url === '#/' + course + '/bank/discovery10'
      ? <button key={resource.url} onClick={() => practice(undefined, 'discovery10')}>{resource.title}</button>
      : resource.url === '#/' + course + '/bank/unseen10'
      ? <button key={resource.url} onClick={() => practice()}>{resource.title}</button>
      : <a key={resource.title + resource.url} data-kind={resource.kind} href={resource.url} target="_blank" rel="noopener"
          onClick={remember}>{resource.title}</a>
  )}</div>;
}

function Drills({ ids, course, data, records, practice }: Pick<PointProps, 'course' | 'data' | 'records' | 'practice'> & { ids?: string[] }) {
  if (!ids?.length) return null;
  return <div className="plan-drills" aria-label="必练题">
    <div className="plan-drill-head">
      <h5>必练题</h5>
      {ids.length > 1 && <button onClick={() => practice(ids)}>连做本项 {ids.length} 题</button>}
    </div>
    {ids.map((id) => {
      const q = data.by[id];
      const state = stateOf(records, id);
      return <button key={id} disabled={!q} onClick={() => practice([id])}>
        <span className={'st ' + state} aria-label={questionState[state]} title={questionState[state]} />
        <span className="plan-qid">{id.replace(course.toLowerCase() + '-', '').toUpperCase()}</span>
        <span>{q?.data.title ?? '题目已移除'}</span>
      </button>;
    })}
  </div>;
}

export function PlanMaterials(props: PointProps) {
  const { point } = props;
  return <>
    {point.method && <p>{point.method}</p>}
    {point.mastery && <p className="plan-mastery"><strong>验收</strong> {point.mastery}</p>}
    <Resources {...props} resources={point.resources} />
    <Drills {...props} ids={point.questions} />
  </>;
}

export function DiscoveryPoint({ discovery, stage, navigate, ...props }: PointProps & {
  discovery: PlanDiscovery; stage?: string; navigate: (stage: string) => void;
}) {
  const { point, records, practice } = props;
  const help = stage === 'help' || stage?.startsWith('help-');
  const selected = stage?.match(/^help-(\d+)$/);
  const index = selected ? Number(selected[1]) : -1;
  const blocker = discovery.blockers[index];
  const resources = blocker?.resources
    ? point.resources?.filter((r) => blocker.resources!.includes(r.url))
    : point.resources;
  const attempted = !!stage && (!!blocker || stage === 'retry' || stage === 'transfer' || !!records?.latest[discovery.first]);
  const extra = point.questions?.filter((id) => id !== discovery.first && id !== discovery.transfer);
  const [methodOpen, setMethodOpen] = useState(false);
  return <div className="discovery">
    <div className="actions">
      <button className="primary" onClick={() => practice([discovery.first], attempted || help ? 'retry' : 'first')}>
        {attempted || help ? '回到原题，再试一次' : '先试这道练习题'}
      </button>
      {!help && <button onClick={() => navigate('help')}>我卡住了，找原因</button>}
    </div>
    {help && <div className="discovery-help">
      <h5>卡在哪一步？</h5>
      <div className="discovery-choices">{discovery.blockers.map((reason, i) =>
        <button key={reason.label} aria-pressed={index === i} onClick={() => navigate('help-' + i)}>{reason.label}</button>
      )}</div>
      {blocker && <div className="discovery-capsule" aria-live="polite">
        <h5>从这里试</h5><p>{blocker.hint}</p>
        <h5>这题要用的知识</h5><p>{discovery.knowledge}</p>
        <Resources {...props} resources={resources} />
      </div>}
    </div>}
    {attempted && <>
      <p>先用自己的话说一句：遇到这种题，我先……，再……。</p>
      <div className="actions">
        <button onClick={() => setMethodOpen(!methodOpen)} aria-expanded={methodOpen}>
          {methodOpen ? '收起通用方法' : '对照我的解题方法'}
        </button>
        <button onClick={() => practice([discovery.transfer], 'transfer')}>换一道迁移题</button>
      </div>
      {methodOpen && <div className="discovery-capsule">
        <h5>通用方法</h5><p>{discovery.method}</p>
        {point.mastery && <p className="plan-mastery"><strong>验收</strong> {point.mastery}</p>}
      </div>}
      {(!!extra?.length || !!point.resources?.length) && <details className="discovery-more">
        <summary>本项其余练习与材料</summary>
        <Resources {...props} resources={point.resources} />
        <Drills {...props} ids={extra} />
      </details>}
    </>}
  </div>;
}
