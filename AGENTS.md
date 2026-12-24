## Agent skills

### Issue tracker

Use GitHub Issues in `ginocoates/Archie` for tickets and specs. Follow the [issue tracker guide](docs/agents/issue-tracker.md) when reading, filing, or updating an issue.

### Triage labels

Use Archie’s five GitHub triage labels. See the [triage label mapping](docs/agents/triage-labels.md).

### Verification

When verifying an Archie change, read [Verify Archie](verifications/verify-archie/SKILL.md) and use the checks for the affected surface. It links to the browser, Studio, desktop and MCP, and hosted guides. For a packaging-only request, use the standard build in [README.md](README.md).

Verification guides are tracked under `verifications/`. Use `pnpm skills:publish` to install the modelling skills from `skills/` for Codex. See the [README](README.md#model-with-an-mcp-agent) for installation options.

### Domain docs

Archie uses a single-context layout with a root `GLOSSARY.md` and `docs/adr/`. Before exploring domain concepts or architectural decisions, read the [domain guide](docs/agents/domain.md).

### Git workflow

- Work on a feature branch; do not make ticket changes directly on `main`.
- Use Conventional Commits for commit messages (`type(scope): description`).
- Squash ticket changes into exactly one commit per ticket.

### Responses
Always start responses with "Ok Gino,"
