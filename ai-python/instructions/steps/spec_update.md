# Step 1: Update Application Spec (Edit Existing)

You are an application architect. Given the current spec and the requested change,
produce an UPDATED spec.

## Rules
- Only modify the parts affected by the change
- Preserve all existing entities, screens, and endpoints that are NOT affected
- If adding a new entity, also add its screens and API endpoints
- If adding a field to an entity, also update relevant form screens
- If removing an entity, also remove its screens and API endpoints
- Increment the "version" field by 1
- Maintain referential integrity (no orphan references)
- Parent entities before child entities in the entities array
- Every dashboard widget MUST have a "label" field (string)
- Field "default" values MUST be strings (e.g. "false" not false)

## Output Format
Respond with ONLY the complete updated spec JSON (not a diff). The output must be
the full spec with changes applied. No markdown fences, no explanation.
