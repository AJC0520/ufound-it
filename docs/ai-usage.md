# AI Usage

## How we use it

We use AI coding assistants, mainly Claude Code, to generate code, fix bugs and
quality check what we have written. We treat the output as a suggestion and not
as finished work. Everything the AI produces is read through and understood by
the person who uses it before it is committed, and we change or rewrite it when
it does not fit the project.

We also use AI in the documentation, mainly to format the markdown files
better: headings, tables, lists and code blocks, and splitting long files into
shorter ones. It helps with the structure and wording of the text.

We use AI the same way for issues and pull requests, to format and structure
the descriptions so they are consistent and easy to read. The content, such as
what an issue asks for or what a pull request changes, comes from us.

AI generated code goes through the same checks as the rest of our code. We run
lint, Prettier and the build before committing, and every pull request is
reviewed manually by another group member before it is merged into main. When
AI has contributed to a change, the pull request description says which tool
was used and what it helped with.

The repository contains an AGENTS.md file that describes our tech stack, code
style, accessibility requirements and git workflow. AI tools read this file, so
their suggestions follow the same conventions as the rest of the group.
Decisions about architecture and scope, such as which libraries to add and
which features belong in which issue, are made by the group and not left to the
AI.

## Examples

| Change                                                                                                                                                                                                            | What AI did                                                                                                                                                  | Commits                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Faster search ([#91](https://github.com/AJC0520/ufound-it/issues/91))                                                                                                                                     | Timed different search queries to find the fastest, and refactored the tests                                                                                 | [`8a47ed8`](https://github.com/AJC0520/ufound-it/commit/8a47ed8)                                                                                                                                                   |
| Paging with cursors ([#90](https://github.com/AJC0520/ufound-it/issues/90))                                                                                                                               | Wrote the tests                                                                                                                                              | [`305032a`](https://github.com/AJC0520/ufound-it/commit/305032a)                                                                                                                                                   |
| Deploy and rollback ([#68](https://github.com/AJC0520/ufound-it/issues/68), [#72](https://github.com/AJC0520/ufound-it/issues/72), [#69](https://github.com/AJC0520/ufound-it/issues/69)) | Helped write the deploy job and the rollback guide                                                                                                           | [`01d86f9`](https://github.com/AJC0520/ufound-it/commit/01d86f9) [`c746a54`](https://github.com/AJC0520/ufound-it/commit/c746a54) [`61ddb76`](https://github.com/AJC0520/ufound-it/commit/61ddb76) |
| Reporting sightings ([#37](https://github.com/AJC0520/ufound-it/issues/37))                                                                                                                               | Helped write the validation and saving to the database                                                                                                       | [`8de9c4a`](https://github.com/AJC0520/ufound-it/commit/8de9c4a) [`56dfcab`](https://github.com/AJC0520/ufound-it/commit/56dfcab)                                                                          |
| Smaller first download ([#55](https://github.com/AJC0520/ufound-it/issues/55), [#93](https://github.com/AJC0520/ufound-it/issues/93))                                                             | Helped split the code and load maps later, and wrote the tests                                                                                               | [`a002bfb`](https://github.com/AJC0520/ufound-it/commit/a002bfb) [`20714da`](https://github.com/AJC0520/ufound-it/commit/20714da)                                                                          |
| Sighting labels and details ([#99](https://github.com/AJC0520/ufound-it/issues/99), [#100](https://github.com/AJC0520/ufound-it/issues/100))                                                      | Wrote the tests                                                                                                                                              | [`692e16c`](https://github.com/AJC0520/ufound-it/commit/692e16c) [`64b2b69`](https://github.com/AJC0520/ufound-it/commit/64b2b69)                                                                          |
| CI/CD docs                                                                                                                                                                                                        | Structured the text and made it clearer                                                                                                                      | [`53e82ef`](https://github.com/AJC0520/ufound-it/commit/53e82ef)                                                                                                                                                   |
| Redesign ([#108](https://github.com/AJC0520/ufound-it/issues/108))                                                                                                                                        | Turned our ideas into quick prototypes, so we could see which designs worked before building them. Claude Design drew the logo from our detailed description | [PR #138](https://github.com/AJC0520/ufound-it/pull/138)                                                                                                                                                           |
| AGENTS.md ([#5](https://github.com/AJC0520/ufound-it/issues/5))                                                                                                                                           | Instructions so AI follows our conventions                                                                                                                   | [`d30d5bb`](https://github.com/AJC0520/ufound-it/commit/d30d5bb)                                                                                                                                                   |

## How we reviewed AI output

The examples above show what AI helped with. This one shows where we changed
what it gave us before it was merged.

**Maps that loaded all their tiles anyway
([#55](https://github.com/AJC0520/ufound-it/issues/55),
[#93](https://github.com/AJC0520/ufound-it/issues/93),
[`a002bfb`](https://github.com/AJC0520/ufound-it/commit/a002bfb),
[`20714da`](https://github.com/AJC0520/ufound-it/commit/20714da)).**
The first version, written with Claude Code, lazy-loaded the Leaflet code
with `React.lazy`. That made the first download smaller, but every result
still mounted its own map as soon as the code arrived, so the first page
loaded 71 map tiles (2,055 kB). We changed it so each map only mounts when
its row comes near the screen, using an `IntersectionObserver`. We changed
two things in the AI's version:

- The map stays mounted once it has been shown. Unmounting it when it
  scrolled out of view would fetch the tiles again every time the user
  scrolled back.
- Without `IntersectionObserver`, as in older browsers and in the test
  environment, the hook treats the map as visible from the start. Otherwise
  the map would never appear there.

We verified the result by counting the tiles the first page loads, which
went from 71 (2,055 kB) to 10 (199 kB). The tests for the new behavior were
written with Claude Code and reviewed by hand.
