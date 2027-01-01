# Security policy

## Reporting a vulnerability

Please report it privately through [GitHub's security advisories](https://github.com/asilgumus/blacklight/security/advisories/new), not in a public issue. Include a small document or command that shows the problem. This is a volunteer project, so there is no guaranteed response time.

**Vulnerabilities** include: a document that runs code, causes a network request, escapes the limits while `timeoutMs`, `createScanner` or the command is used, writes outside the `--out` folder, or sends control codes to the terminal; and ways to use the website's server to reach private addresses or spend its AI budget.

**Not vulnerabilities, but welcome as public issues:** an attack that is missed, or a false alarm. No detector catches everything; see the [threat model](docs/THREAT_MODEL.md).

## Supported versions

Only the latest version gets fixes.
