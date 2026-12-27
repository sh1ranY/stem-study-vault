import type { Blank } from '../shared/blanks';

export type Link = { title: string; url: string; kind: 'video' | 'link'; site: string; seg?: string; role?: 'core' | 'extra' };
export type VideoGroup = { h: string; t?: string; p?: string; links: Link[] };
export type UnitMeta = { id: string; label: string; title: string; kind?: 'overview' };
export type Layout = { id: string; label: string; units: UnitMeta[] };
export type Course = { code: string; name: string; term: string; sort: number; layouts: Layout[]; count: number; papers: number };

export type QData = {
  title: string; lecture: string; tags: string[]; detailTags?: string[]; difficulty: number;
  prompt: string; options?: string[]; answer?: number[]; blanks?: Blank[]; solution: string; source?: string;
  solutionStatus?: string; images?: string[]; solutionImages?: string[]; label?: string; marks?: number;
};
export type Question = { id: string; unit_lecture: string | null; unit_week: string | null; updated_at: number; data: QData };
export type PlanResource = { title: string; url: string; kind?: 'video' | 'reading' | 'action' };
export type PlanDiscovery = {
  first: string; transfer: string; knowledge: string; method: string;
  blockers: { label: string; hint: string; resources?: string[] }[];
};
export type PlanPoint = {
  id: string; title: string; minutes: number; method?: string; mastery?: string;
  resources?: PlanResource[]; questions?: string[]; discovery?: PlanDiscovery;
};
export type PlanGroup = { id: string; title: string; description?: string; points: PlanPoint[] };
export type StudyPlan = { groups: PlanGroup[]; checked: string[] };
export type UnitContent = { md: string; updated_at: number; studyPlan?: StudyPlan | null };
// 单元引用的题（期末复习单元用）：题目本身仍归原来那一讲/那一周，做题记录共用。
// note 是只在这个单元里显示的提示（Markdown），从这里进去做题时显示在题面上方
export type UnitRef = { q: string; label?: string; group?: string; note?: string };
export type UnitRefs = { title?: string; items: UnitRef[] };
export type UnitRow = { layout: string; id: string; videos: VideoGroup[]; refs: UnitRefs | null; updated_at: number; size: number };
export type CourseData = { questions: Question[]; by: Record<string, Question>; units: Record<string, UnitRow> };

export type Result = 'ok' | 'half' | 'no';
export type Rec = { first?: Result; r: Result; n: number; w: number; t: number };
export type Records = { latest: Record<string, Rec>; stars: Set<string> };

export type Paper = { navigation: 'free' | 'forward'; id: string; title: string; minutes: number; note: string; pdf: string | null; solution_pdf: string | null; count: number };
export type MockSummary = { id: number; paper_id: string; started_at: number; deadline: number; submitted_at: number | null; score: Score | null };
export type Score = { got: number; total: number; auto: number; per: Record<string, string> };
export type MockItem = QData & { id: string; multiple?: boolean };
export type Mock = MockSummary & {
  now: number; position: number; answers: Record<string, { picked?: number[]; notes?: string }>;
  paper: Paper & { items: MockItem[] };
};

export type Route =
  | { view: 'unit'; course: string; layout?: string; unit?: string; section?: string; stage?: string }
  | { view: 'bank'; course: string }
  | { view: 'stats'; course: string }
  | { view: 'mocks'; course: string; paper?: string }
  | { view: 'mock'; course: string; id: number }
  | { view: 'edit'; course: string; layout: string; unit: string }
  | { view: 'qedit'; course: string; qid: string }
  | { view: 'practice'; course: string; qids?: string };
