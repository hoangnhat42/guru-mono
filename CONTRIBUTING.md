# Contributing to GURU Mono

Thank you for helping improve GURU. Contributions to code, documentation,
tests, and issue triage are welcome.

## Before you start

- Search existing issues and pull requests first.
- Open an issue before a large architectural or contract change.
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development workflow

1. Fork the repository and create a focused branch.
2. Keep changes scoped and update documentation when behavior changes.
3. Run the checks for every runtime you touched:

   ```bash
   (cd backend-go && go test ./...)
   (cd frontend-react && bun install --frozen-lockfile && bun run build)
   (cd ai-python && python -m pip install -e '.[dev]' && python -m pytest)
   docker compose -p guru-ai config --quiet
   ```

4. Open a pull request that explains the problem, approach, and verification.

Do not commit API keys, tokens, passwords, private keys, populated `.env`
files, generated build output, or personal deployment configuration.

## Architecture changes

Trace cross-service changes through the React client, Go control plane, Python
AI service, database migrations, and generated templates. Keep API and SSE
contracts backward-compatible when practical. A schema change must include a
new migration; never edit an applied migration.

## Review

Maintainers may request smaller commits, additional validation, or design
discussion. Pull requests require a passing CI run and maintainer approval.
