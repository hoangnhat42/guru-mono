-- Project specs: stores the IR (Intermediate Representation) for each project.
-- The spec is the structured contract between all AI pipeline steps.
-- Versioned: every spec update increments the version.

CREATE TABLE IF NOT EXISTS project_specs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    spec JSONB NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_specs_project ON project_specs(project_id);
