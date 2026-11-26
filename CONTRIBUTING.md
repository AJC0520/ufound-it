# Contributing

Guidelines for how we work together on this project

## Getting started

Setting up the database, backend and frontend is described in
[README.md](README.md#running-the-project). Always run `npm install` again
after pulling changes that touch `package.json`.

## Branching

- One branch per issue, as a rule.
- A branch can cover several issues when they are closely related, for
  example when they change the same code or one cannot be done without the
  other. Keep the pull request small enough to review, and list every issue
  in its description (`Closes #12`, `Closes #13`).
- Naming: `<issue-number>-<short-description>`, e.g.
  `155-add-multi-select-filters-with-result-counts`. _Create a branch_ on the
  issue page gives this name. For several issues, use the main one's number.

## Issues

- All work should have a corresponding issue, even small things. This makes it easy to trace who did what.
- Assign yourself to the issue you start working on, so two people don't end up doing the same thing.
- Use labels to keep track, e.g. `setup`, `frontend`, `testing`, `docs`, `bug`.
- Write issues concrete enough to be resolved with a single PR. Split large tasks into several issues rather than making one giant one.

## Commits

**Format**

```
<Type>: <Short, capitalized subject line (≤50 chars)>

[Optional body explaining what and why, wrapped at 72 chars]
```

**Rules**

- Separate subject from body with a blank line
- Limit the subject line to 50 characters
- Capitalize the subject line
- Do not end the subject line with a period
- Use the imperative mood in the subject line (e.g., "Add", "Fix", "Refactor")
- Wrap the body at 72 characters
- Use the body to explain what and why, not how
- Reference the issue the commit belongs to, e.g. `#12`, and use `Closes #12` in the final commit or the PR description to auto-close it on merge
  **Types**

- `Feat`: new feature
- `Fix`: bug fix
- `Docs`: documentation
- `Style`: formatting, whitespace, etc.
- `Refactor`: code changes that don't affect behavior
- `Test`: adding or fixing tests
- `Chore`: build or maintenance tasks
- `Perf`: makes the app faster or lighter, without changing what it does
- `Wip`: work in progress

**Example**

```
Feat: Let users enter duration with a unit

The report form asked for the duration in seconds, so a 15 minute
sighting had to be entered as 900. Add a unit select next to the
number input. The form converts the value to seconds before
submitting, so the API and database stay unchanged.

Closes #154
```

## Pull requests

- Open a PR against `main` when the branch is ready for review, not before.
- The PR description should link to the issue it resolves, briefly explain what was done, and say how AI was used, if it was: which tool, what it helped with and what was changed by hand (see [docs/ai-usage.md](docs/ai-usage.md)).
- Before requesting review, make sure:
  - `npm run lint` runs with no errors or warnings
  - `npm run format:check` passes
  - `npm run test` passes, and `npm run test:e2e` for changes to the UI
  - `npm run test:e2e:real` passes for changes to the API, the database
    queries or the pages they feed. CI only runs these tests after the merge
    is deployed, not on the pull request (see
    [docs/ci-cd.md](docs/ci-cd.md#end-to-end-tests-against-the-live-site))
  - The change has been tested manually in the browser, at both desktop and mobile widths
- Resolve merge conflicts on your own branch before requesting a new review, not on `main`.

**Before a pull request can be merged.** `main` is protected, so nobody can
push to it directly, and GitHub enforces these:

1. **CI passes.** The `checks` job must be green (see
   [docs/ci-cd.md](docs/ci-cd.md#continuous-integration)).
2. **A group member approves it.** You cannot approve your own
   pull request, and approvals from staff do not count.
3. **Every review comment is resolved.** Reply to each one, fix it or
   explain why not, then click _Resolve conversation_.
4. **New commits dismiss the approval.** If you change something after
   being approved, ask for another review, so what was approved is what
   gets merged.

## Code review

- Check that the code actually solves what the issue asks for, not just that it runs.
- Look for correct use of TypeScript types, props/state, and reusable components where it makes sense.
- Comment constructively and suggest concrete changes rather than just rejecting.
- Test the branch locally for larger changes rather than only reading the diff.
- Wait to approve until comments have been addressed or resolved.
