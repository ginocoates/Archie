# Domain docs

## Layout and reading rules

This repo uses a single-context layout:

- `GLOSSARY.md` at the repo root defines domain vocabulary.
- `docs/adr/` holds architectural decision records.

Before exploring the codebase, read the glossary and ADRs relevant to the area of work.

If these files are absent, proceed silently. Domain modeling creates them when terms or decisions are resolved.

## Vocabulary

Use glossary terms in issue titles, proposals, hypotheses, and test names. Respect explicitly avoided synonyms.

If a needed concept is missing, reconsider whether the term belongs to the project; record real gaps for domain modeling.

## ADR conflicts

If a proposal contradicts an existing ADR, identify the ADR and explain why its decision should be revisited.
