CREATE TABLE unit_plans (
  course TEXT NOT NULL,
  layout TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data) AND json_type(data, '$.groups') IS 'array'),
  PRIMARY KEY (course, layout, unit_id),
  FOREIGN KEY (course, layout, unit_id) REFERENCES units(course, layout, id)
);

CREATE TABLE unit_plan_progress (
  course TEXT NOT NULL,
  layout TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  completed_at INTEGER, -- NULL when the learner has unchecked this point
  PRIMARY KEY (course, layout, unit_id, item_id),
  FOREIGN KEY (course, layout, unit_id) REFERENCES unit_plans(course, layout, unit_id)
);
