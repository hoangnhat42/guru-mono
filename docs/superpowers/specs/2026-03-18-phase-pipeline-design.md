# Phase Pipeline — Design Spec

> **Goal:** Add a phase-based tracking panel so AI generates code in structured phases (BA → Frontend → Backend → Testing → Deploy) with user validation gates between phases.

## Data Model

### project_phases
| Column | Type | Description |
|--------|------|-------------|
| id | UUID PK | |
| project_id | UUID FK | Links to projects table |
| phase_key | VARCHAR | e.g. "ba", "design_frontend", "backend" |
| phase_label | VARCHAR | e.g. "Business Analysis" |
| phase_order | INT | Sequential order (1, 2, 3...) |
| status | VARCHAR | locked / in_progress / completed |
| auto_advance | BOOLEAN | true = AI auto-marks done |
| summary | TEXT | AI's output summary |
| created_at | TIMESTAMPTZ | |
| completed_at | TIMESTAMPTZ NULL | |

### project_documents
| Column | Type | Description |
|--------|------|-------------|
| id | UUID PK | |
| project_id | UUID FK | |
| name | VARCHAR | Original filename |
| mime_type | VARCHAR | |
| size | INT | Bytes |
| content_text | TEXT | Extracted text for AI context |
| storage_path | VARCHAR | Path on disk |
| created_at | TIMESTAMPTZ | |

## Guru Tags

```xml
<guru-plan>
  <phase key="ba" label="Business Analysis" auto_advance="true"/>
  <phase key="design_frontend" label="Design Frontend" auto_advance="false"/>
  <phase key="backend" label="Backend API" auto_advance="false"/>
</guru-plan>

<guru-phase-complete key="ba" summary="Identified 3 entities..."/>
<guru-phase-start key="design_frontend"/>
```

## Flow

1. User sends message → AI gets "no phases yet, start with BA"
2. AI outputs BA plan + `<guru-plan>` + `<guru-phase-complete key="ba">`
3. Backend creates phase records, marks BA done (auto_advance)
4. Frontend shows PhasePanel. Next phase = in_progress
5. For auto_advance=false: user must click "Mark as Done"
6. AI receives current phase in context, generates ONLY that phase's code
7. Repeat until all phases complete

## API Endpoints

- `GET /containers/:id/phases` — list phases
- `PATCH /containers/:id/phases/:key` — mark done (user)
- `POST /containers/:id/documents` — upload KB file
- `GET /containers/:id/documents` — list KB files
- `DELETE /containers/:id/documents/:docId` — remove KB file

## Frontend

PhasePanel component (~250px) between chat and preview in generation mode:
- Knowledge Base card (upload + file list)
- Phase list with collapsible items
- Status badges: Completed (green), In Progress (blue), Locked (gray)
- "Mark as Done" button for manual phases

## System Prompt Injection

Before each AI call, append current phase context + KB documents to system prompt.
AI is instructed to ONLY generate code for the current phase.
