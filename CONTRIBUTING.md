# Contributing

Guidelines for how we work together on this project

## Getting started

```bash
git clone <repo-url>
cd <repo-folder>
npm install
npm run dev
```

Always run `npm install` again after pulling changes that touch `package.json`.

## Branching

- One branch per issue.
- Naming: `<type>/<short-description>`, e.g.:
  - `feature/favorites-localstorage`
  - `fix/filter-reset-bug`
  - `docs/readme-setup`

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
Feat: add favorite button to resource card

Adds a star icon on each resource card that toggles a favorite
state stored in localStorage, so favorites persist across
browser restarts as required by the assignment.
```

## Pull requests

- Open a PR against `main` when the branch is ready for review, not before.
- The PR description should link to the issue it resolves and briefly explain what was done.
- Before requesting review, make sure:
  - `npm run lint` runs with no errors or warnings
  - `npm run test` passes
  - The change has been tested manually in the browser, at both desktop and mobile widths
- Resolve merge conflicts on your own branch before requesting a new review, not on `main`.

## Code review

- Check that the code actually solves what the issue asks for, not just that it runs.
- Look for correct use of TypeScript types, props/state, and reusable components where it makes sense.
- Comment constructively and suggest concrete changes rather than just rejecting.
- Test the branch locally for larger changes rather than only reading the diff.
- Wait to approve until comments have been addressed or resolved.
