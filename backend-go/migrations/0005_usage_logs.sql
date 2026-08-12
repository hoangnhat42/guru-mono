-- Usage logs: one row per LLM generation request.
-- Used for analytics, billing, and debugging runaway costs.

CREATE TABLE IF NOT EXISTS usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    container_id TEXT NOT NULL,
    request_type TEXT NOT NULL DEFAULT 'pipeline', -- 'pipeline' | 'legacy'
    model TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    duration_ms INTEGER,
    status TEXT NOT NULL DEFAULT 'ok', -- 'ok' | 'error' | 'cancelled'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_user_created
    ON usage_logs(user_id, created_at DESC);
