# AGENTS.md
## Project overview

- **Name:** UFOund it
- **What it is:** UFOund it, is a webapp that displays UFO sightings.
- **Dataset:** CSV file, approx 15mb.
- **Course context:** NTNU IT2810 project. Must be reproducible, accessible and sustainable.

## Tech stack

| Area | Choice |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| State management | TODO
| API | GraphQL (custom backend, Node + TypeScript)
| GraphQL client | Apollo Client
| Database | TODO |
| Testing | Vitest (components), TODO (e2e tool), TODO (API testing) |
| Linting / formatting | ESLint, Prettier |
| UI libraries | TODO |

## Commands

Run from the repository root unless noted.

```bash
# Install dependencies
npm install

# Start frontend dev server
npm run dev

# Start backend
TODO

# Build
TODO

# Lint
npm lint

# Format
npm run format:check

# Run unit/component tests
TODO

# Run end-to-end tests
TODO
```

## Folder structure

```
TODO
# frontend/
#   src/
#     components/
#     pages/
#     graphql/
#     store/
# backend/
#   src/
#     schema/
#     resolvers/
#     db/
# docs/
```

## Code style

- TypeScript strict mode. Avoid `any`.
- Follow ESLint and Prettier. Run lint and format before committing.
- Functional React components with hooks.
- Naming: TODO (`PascalCase` components, `camelCase` functions and variables, `kebab-case` for non-component files)
- Comments should explain why, not what. Write them so external readers can follow the code.

## Accessibility

- Use semantic HTML first. Use ARIA only when semantic elements are not enough.
- All interactive elements must be reachable and usable with the keyboard.
- Visible focus styles. Sufficient color contrast (WCAG AA).
- Images need meaningful `alt` text. Form inputs need labels.

## Sustainability

- Keep the bundle small. Avoid adding dependencies without discussion.
- Optimize and lazy-load images.
- Avoid unnecessary network requests (debounce search, paginate or scroll-load results).
- Sort and filter on the server so the client only loads what it shows.
- 
## Git and workflow

- Work on feature branches. Never push directly to `main`.
- One issue per branch, small and focused pull requests, linked to the issue (`Closes #123`).
- Every pull request needs at least one review from another group member.
- Commit message style: @CONTRIBUTING.MD

## Boundaries

Always:
- Run lint and tests before proposing a change is done.
- Ask before making large or cross-cutting changes.

Ask first:
- Adding or upgrading dependencies.
- Changing the database schema or GraphQL schema.
- Changing project structure or tooling.

Never:
- Commit secrets, credentials or `.env` files.
- Use Docker for the database or backend (course requirement).
- Edit generated files or lock files by hand.

## Deployment

- **VM address:** TODO (`http://your-vm.example.com/project2`)
- **Backend port:** 3001
- **How to deploy:** TODO

## AI usage documentation

The course requires documentation of how AI is used. When AI tools contributed to a change:

- Mention it in the pull request description (tool used, what it helped with, what was changed by hand).
- AI output must always be reviewed and understood by the author before it is merged.
