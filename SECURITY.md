# Security Policy

## Supported versions

Security fixes are made on the latest `main` branch. Older commits, forks, and
generated applications are not independently supported.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Use GitHub's
[private vulnerability reporting](https://github.com/hoangnhat42/guru-mono/security/advisories/new)
to share the affected component, reproduction steps, impact, and any proposed
fix. Do not include real credentials or personal data.

The maintainer will acknowledge the report, validate its scope, coordinate a
fix, and credit the reporter unless anonymity is requested. Please allow time
for a patch before public disclosure.

## Security model

GURU mounts the Docker socket and executes AI-generated code. Treat a GURU host
as privileged infrastructure: isolate it, use least-privilege credentials,
rotate secrets, and never expose development defaults to the public internet.
