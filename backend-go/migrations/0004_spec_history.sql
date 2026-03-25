-- Spec history: one row per spec version, never deleted.
-- Written before every UpsertSpec so users can rollback bad generations.

CREATE TABLE IF NOT EXISTS spec_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    spec JSONB NOT NULL,
    version INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_spec_history_project_version
    ON spec_history(project_id, version DESC);
