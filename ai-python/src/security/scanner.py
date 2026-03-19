"""Post-generation security scanner.

Scans generated code for common security vulnerabilities:
- Hardcoded secrets
- SQL injection patterns
- Missing authentication checks
- Unsafe patterns
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import Enum

import structlog

logger = structlog.get_logger()


class Severity(str, Enum):
    CRITICAL = "critical"
    WARNING = "warning"
    INFO = "info"


@dataclass
class SecurityFinding:
    """A security issue found in generated code."""
    severity: Severity
    rule: str
    message: str
    file_path: str
    line: int = 0
    snippet: str = ""


@dataclass
class ScanResult:
    """Result of a security scan."""
    findings: list[SecurityFinding] = field(default_factory=list)
    files_scanned: int = 0

    @property
    def has_critical(self) -> bool:
        return any(f.severity == Severity.CRITICAL for f in self.findings)

    @property
    def critical_count(self) -> int:
        return sum(1 for f in self.findings if f.severity == Severity.CRITICAL)

    @property
    def warning_count(self) -> int:
        return sum(1 for f in self.findings if f.severity == Severity.WARNING)


# --- Secret patterns ---
_SECRET_PATTERNS = [
    (re.compile(r'(?:api[_-]?key|apikey)\s*(?::=|[:=])\s*["\'][A-Za-z0-9_\-]{16,}["\']', re.IGNORECASE), "Possible hardcoded API key"),
    (re.compile(r'(?:password|passwd|pwd)\s*(?::=|[:=])\s*["\'][^"\']{4,}["\']', re.IGNORECASE), "Possible hardcoded password"),
    (re.compile(r'(?:secret|token)\s*(?::=|[:=])\s*["\'][A-Za-z0-9_\-]{16,}["\']', re.IGNORECASE), "Possible hardcoded secret/token"),
    (re.compile(r'sk-[A-Za-z0-9]{20,}'), "Possible OpenAI API key"),
    (re.compile(r'(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}'), "Possible GitHub token"),
    (re.compile(r'Bearer\s+[A-Za-z0-9_\-\.]{20,}'), "Possible hardcoded Bearer token"),
]

# --- SQL injection patterns (Go) ---
# Note: fmt.Sprintf with only %s for schema/table names is OK (multi-tenant pattern)
# Only flag when %s/%v/%d are used for VALUES, WHERE conditions, etc.
_SQL_INJECTION_PATTERNS = [
    # Only flag fmt.Sprintf when user values go into WHERE/VALUES (not schema names or SET search_path)
    (re.compile(r'fmt\.Sprintf\s*\([^)]*(?:VALUES\s*\(|WHERE\s+\w+\s*=)\s*[^$]*%[svd]', re.IGNORECASE), "SQL query interpolates user values with fmt.Sprintf — use $1, $2 params"),
    (re.compile(r'(?:query|exec)\s*\(\s*["\'].*\+\s*\w+', re.IGNORECASE), "SQL query with string concatenation"),
    (re.compile(r'f".*(?:SELECT|INSERT|UPDATE|DELETE|WHERE)', re.IGNORECASE), "SQL query in f-string — use parameterized queries"),
]

# --- Missing auth patterns (Go/Gin) ---
_MISSING_AUTH_PATTERNS = [
    (re.compile(r'\.(?:GET|POST|PUT|DELETE|PATCH)\s*\(\s*"/api/'), "API route — verify auth middleware is applied"),
]

# --- Unsafe patterns ---
_UNSAFE_PATTERNS = [
    (re.compile(r'cors\.Default\(\)'), "CORS default allows all origins — use specific whitelist"),
    (re.compile(r'AllowAllOrigins:\s*true', re.IGNORECASE), "CORS allows all origins — security risk"),
    (re.compile(r'localStorage\.setItem\s*\([^)]*(?:token|jwt|auth)', re.IGNORECASE), "Storing auth token in localStorage — use httpOnly cookies"),
    (re.compile(r'eval\s*\('), "eval() usage — potential code injection"),
    (re.compile(r'innerHTML\s*='), "innerHTML assignment — potential XSS"),
    (re.compile(r'dangerouslySetInnerHTML'), "dangerouslySetInnerHTML — potential XSS, ensure input is sanitized"),
]


def scan_files(files: dict[str, str]) -> ScanResult:
    """Scan a dictionary of {file_path: content} for security issues.

    Args:
        files: Dict mapping file paths to file content strings.

    Returns:
        ScanResult with all findings.
    """
    result = ScanResult(files_scanned=len(files))

    for file_path, content in files.items():
        if not content:
            continue

        lines = content.split("\n")

        # Check secrets (CRITICAL)
        for pattern, message in _SECRET_PATTERNS:
            for i, line in enumerate(lines, 1):
                if pattern.search(line):
                    # Skip if it's a comment or in a test/example context
                    stripped = line.strip()
                    if stripped.startswith("//") or stripped.startswith("#") or stripped.startswith("*"):
                        continue
                    result.findings.append(SecurityFinding(
                        severity=Severity.CRITICAL,
                        rule="hardcoded_secret",
                        message=message,
                        file_path=file_path,
                        line=i,
                        snippet=line.strip()[:100],
                    ))

        # Check SQL injection (CRITICAL)
        for pattern, message in _SQL_INJECTION_PATTERNS:
            for i, line in enumerate(lines, 1):
                if pattern.search(line):
                    result.findings.append(SecurityFinding(
                        severity=Severity.CRITICAL,
                        rule="sql_injection",
                        message=message,
                        file_path=file_path,
                        line=i,
                        snippet=line.strip()[:100],
                    ))

        # Check unsafe patterns (WARNING)
        for pattern, message in _UNSAFE_PATTERNS:
            for i, line in enumerate(lines, 1):
                if pattern.search(line):
                    result.findings.append(SecurityFinding(
                        severity=Severity.WARNING,
                        rule="unsafe_pattern",
                        message=message,
                        file_path=file_path,
                        line=i,
                        snippet=line.strip()[:100],
                    ))

        # Check API routes for auth reminder (INFO)
        if file_path.endswith(".go"):
            for pattern, message in _MISSING_AUTH_PATTERNS:
                for i, line in enumerate(lines, 1):
                    if pattern.search(line):
                        result.findings.append(SecurityFinding(
                            severity=Severity.INFO,
                            rule="auth_check",
                            message=message,
                            file_path=file_path,
                            line=i,
                            snippet=line.strip()[:100],
                        ))

    for finding in result.findings:
        logger.info(
            "security_finding",
            severity=finding.severity,
            rule=finding.rule,
            file=finding.file_path,
            line=finding.line,
            message=finding.message,
        )

    return result
