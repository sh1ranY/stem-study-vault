-- 课程：每门课可以有多种编排（按讲次 / 按周），编排和单元列表存在 layouts 里
CREATE TABLE courses (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  term TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  layouts TEXT NOT NULL            -- JSON: [{id,label,units:[{id,label,title}]}]
);

-- 单元（一讲 / 一周）：讲义 Markdown 和网课列表
CREATE TABLE units (
  course TEXT NOT NULL,
  layout TEXT NOT NULL,
  id TEXT NOT NULL,
  md TEXT NOT NULL DEFAULT '',
  videos TEXT NOT NULL DEFAULT '[]', -- JSON: [{h,t,p,links:[{title,url,kind,site,seg,role}]}]
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (course, layout, id)
);

-- 题目：data 是完整题目 JSON；unit_* 决定它出现在哪一讲 / 哪一周
CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  course TEXT NOT NULL,
  unit_lecture TEXT,
  unit_week TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX questions_course ON questions(course, sort);

-- 整卷：items 是卷内题目 JSON，按原卷顺序
CREATE TABLE papers (
  id TEXT PRIMARY KEY,
  course TEXT NOT NULL,
  title TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  pdf TEXT,
  solution_pdf TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  items TEXT NOT NULL
);

-- 每一次作答都留一条，最新状态由最近一条推出
CREATE TABLE attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  qid TEXT NOT NULL,
  course TEXT NOT NULL,
  result TEXT NOT NULL,            -- ok | half | no
  picked TEXT,                     -- JSON 选项下标
  notes TEXT,
  mode TEXT NOT NULL DEFAULT 'practice', -- practice | mock | import
  created_at INTEGER NOT NULL
);
CREATE INDEX attempts_q ON attempts(qid, created_at);
CREATE INDEX attempts_course ON attempts(course, created_at);

CREATE TABLE stars (
  qid TEXT PRIMARY KEY,
  course TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 计时模考：截止时间由服务器决定
CREATE TABLE mocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL,
  course TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  deadline INTEGER NOT NULL,
  submitted_at INTEGER,
  answers TEXT NOT NULL DEFAULT '{}', -- JSON {itemId: {picked:[...], notes, self}}
  score TEXT                          -- JSON 交卷后的结果
);
