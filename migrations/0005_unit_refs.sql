-- 单元可以引用别处的原题（期末复习单元用）。题目本身仍归原来那一讲/那一周，做题记录共用。
-- 格式：{"title": "期末复习题库", "items": [{"q": "题号", "label": "①05", "group": "分组名", "note": "只在这个单元显示的提示"}]}
ALTER TABLE units ADD COLUMN refs TEXT CHECK (refs IS NULL OR json_valid(refs));
