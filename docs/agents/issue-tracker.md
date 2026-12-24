# GitHub Issues

Archie tracks bugs, feature requests, implementation tickets, and specs in [GitHub Issues](https://github.com/ginocoates/Archie/issues).

Use the GitHub CLI with `--repo ginocoates/Archie`. The local `origin` can use the `github-personal` SSH alias, so pass the repository explicitly. Use `gh auth status --hostname github.com` to check the active account if a command fails with an authentication or permission error.

## Read and select tickets

When given an issue number or URL, read the issue and its comments before working on it. When asked to find work, list open issues and use the requested filters. Add `--label` to filter by labels already in use, such as `bug`, `enhancement`, or `documentation`.

When a skill says to fetch the relevant ticket, use `gh issue view` with `--json number,title,body,labels,comments` to read it in one call.

```sh
gh issue view 123 --comments --repo ginocoates/Archie
gh issue list --state open --repo ginocoates/Archie
gh label list --repo ginocoates/Archie
```

## Publish and update tickets

When asked to publish a ticket or spec, search for related issues first. Put the goal, relevant context, and acceptance criteria in the issue body. Link any related issues. Use `--body-file` for a multiline description or comment.

When a skill says to publish to the issue tracker, create a GitHub issue. Use the [triage label mapping](triage-labels.md) when a skill refers to a triage role.

```sh
gh issue list --state all --search 'search terms' --repo ginocoates/Archie
gh issue create --title 'Issue title' --body-file issue.md --repo ginocoates/Archie
gh issue comment 123 --body-file update.md --repo ginocoates/Archie
gh issue edit 123 --add-label bug --repo ginocoates/Archie
```

Reference the issue as `#123` in the pull request for its implementation. Use `Closes #123` when the pull request completes the ticket and the required verification and signoffs have passed.

## Link related tickets

Use GitHub sub-issues for parent and child tickets, and issue dependencies for blockers. The API takes the linked issue’s numeric database ID. Get it with `gh api repos/ginocoates/Archie/issues/123 --jq .id`. See [GitHub’s sub-issue API](https://docs.github.com/en/rest/issues/sub-issues#add-sub-issue) and [issue dependency API](https://docs.github.com/en/rest/issues/issue-dependencies#add-a-dependency-an-issue-is-blocked-by).

## Pull requests as a triage surface

**PRs as a request surface: no.**
