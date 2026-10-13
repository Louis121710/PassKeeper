# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Use GitHub's
[private vulnerability reporting](../../security/advisories/new) for this repository instead, and include:

- what you found and why it matters,
- steps or a proof of concept to reproduce it,
- the PassKeeper version (Settings, then About).

Reports are acknowledged as soon as the maintainer sees them. Fixes are released once verified, and reporters are credited in
the changelog unless they prefer not to be.

## Supported versions

Only the latest release is supported.

## Scope and honest limits

PassKeeper has **not** been independently audited. The threat model, and what it does and does not defend against, is written
down in [docs/SECURITY-DESIGN.md](docs/SECURITY-DESIGN.md). In particular it does not defend against malware already running as
your user, a compromised operating system, or someone watching you type. Findings in those areas are still welcome but will
be treated as hardening rather than vulnerabilities.

Never paste a real vault file, password or recovery key into an issue.
