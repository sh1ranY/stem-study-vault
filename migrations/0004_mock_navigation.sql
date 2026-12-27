ALTER TABLE papers ADD COLUMN navigation TEXT NOT NULL DEFAULT 'free'
    CHECK (navigation IN ('free', 'forward'));
ALTER TABLE mocks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
