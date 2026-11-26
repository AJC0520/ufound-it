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

## How we write prompts and specs

We prompt the AI the way we would brief a group member: a clear spec, fixed
rules, and a check before anything is merged.

### Before coding

- The issue is the spec. It says what is wrong and why, with a "To do"
  list and a "Done when" list we can check, such as "the axe tests still
  pass". We give it to the AI as it is.
- AGENTS.md sets the rules. Stack, code style, accessibility and git
  workflow, plus what the AI must ask about first (dependencies, schema
  changes) and never do (push to `main`).
- Options before code. For bigger changes the AI lays out the
  approaches and trade-offs, and we choose, as with the new query in
  [#274](https://github.com/AJC0520/ufound-it/issues/274) and the focus order fix in [#283](https://github.com/AJC0520/ufound-it/issues/283).

### While coding

- Small steps. We look at each step in the browser before the next, as
  with the footer in [#264](https://github.com/AJC0520/ufound-it/issues/264).
- Questions before commits. "Is that allowed?", "How does it work
  now?", "What would make this test fail?" Several of the mistakes below were
  found this way.

### Before merging

- Lint, the build and all tests, including the axe checks, must pass.
- Commits and pull requests follow CONTRIBUTING.md and say how AI was used.
- Another group member reviews the pull request.

## Examples

| Change                                                                                                                                                                                                            | What AI did                                                                                                                                                                     | Commits                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Faster search ([#91](https://github.com/AJC0520/ufound-it/issues/91))                                                                                                                                     | Timed different search queries to find the fastest, and refactored the tests                                                                                                    | [`8a47ed8`](https://github.com/AJC0520/ufound-it/commit/8a47ed8)                                                                                                                                                                                                                    |
| Paging with cursors ([#90](https://github.com/AJC0520/ufound-it/issues/90))                                                                                                                               | Wrote the tests                                                                                                                                                                 | [`305032a`](https://github.com/AJC0520/ufound-it/commit/305032a)                                                                                                                                                                                                                    |
| Deploy and rollback ([#68](https://github.com/AJC0520/ufound-it/issues/68), [#72](https://github.com/AJC0520/ufound-it/issues/72), [#69](https://github.com/AJC0520/ufound-it/issues/69)) | Helped write the deploy job and the rollback guide                                                                                                                              | [`01d86f9`](https://github.com/AJC0520/ufound-it/commit/01d86f9) [`c746a54`](https://github.com/AJC0520/ufound-it/commit/c746a54) [`61ddb76`](https://github.com/AJC0520/ufound-it/commit/61ddb76)                                                                  |
| Reporting sightings ([#37](https://github.com/AJC0520/ufound-it/issues/37))                                                                                                                               | Helped write the validation and saving to the database                                                                                                                          | [`8de9c4a`](https://github.com/AJC0520/ufound-it/commit/8de9c4a) [`56dfcab`](https://github.com/AJC0520/ufound-it/commit/56dfcab)                                                                                                                                           |
| Smaller first download ([#55](https://github.com/AJC0520/ufound-it/issues/55), [#93](https://github.com/AJC0520/ufound-it/issues/93))                                                             | Helped split the code and load maps later, and wrote the tests                                                                                                                  | [`a002bfb`](https://github.com/AJC0520/ufound-it/commit/a002bfb) [`20714da`](https://github.com/AJC0520/ufound-it/commit/20714da)                                                                                                                                           |
| Sighting labels and details ([#99](https://github.com/AJC0520/ufound-it/issues/99), [#100](https://github.com/AJC0520/ufound-it/issues/100))                                                      | Wrote the tests                                                                                                                                                                 | [`692e16c`](https://github.com/AJC0520/ufound-it/commit/692e16c) [`64b2b69`](https://github.com/AJC0520/ufound-it/commit/64b2b69)                                                                                                                                           |
| CI/CD docs                                                                                                                                                                                                        | Structured the text and made it clearer                                                                                                                                         | [`53e82ef`](https://github.com/AJC0520/ufound-it/commit/53e82ef)                                                                                                                                                                                                                    |
| Redesign ([#108](https://github.com/AJC0520/ufound-it/issues/108))                                                                                                                                        | Turned our ideas into quick prototypes, so we could see which designs worked before building them. Claude Design drew the logo from our detailed description                    | [PR #138](https://github.com/AJC0520/ufound-it/pull/138)                                                                                                                                                                                                                            |
| AGENTS.md ([#5](https://github.com/AJC0520/ufound-it/issues/5))                                                                                                                                           | Instructions so AI follows our conventions                                                                                                                                      | [`d30d5bb`](https://github.com/AJC0520/ufound-it/commit/d30d5bb)                                                                                                                                                                                                                    |
| Map groups and previews ([#216](https://github.com/AJC0520/ufound-it/issues/216))                                                                                                                         | Claude Design tried out how the highlighted groups could look in light and dark mode. Claude Code then wrote the CSS for the chosen design, the preview cards and the e2e tests | [`a674df1`](https://github.com/AJC0520/ufound-it/commit/a674df1) [`ee8052e`](https://github.com/AJC0520/ufound-it/commit/ee8052e) [`0befba0`](https://github.com/AJC0520/ufound-it/commit/0befba0) [PR #236](https://github.com/AJC0520/ufound-it/pull/236) |
| Duplicate locations without a state ([#227](https://github.com/AJC0520/ufound-it/issues/227))                                                                                                             | Helped write the migration, the SQL and the test                                                                                                                                | [`5b05573`](https://github.com/AJC0520/ufound-it/commit/5b05573) [PR #241](https://github.com/AJC0520/ufound-it/pull/241)                                                                                                                                                   |
| Report form split and place search ([#167](https://github.com/AJC0520/ufound-it/issues/167), [#175](https://github.com/AJC0520/ufound-it/issues/175))                                             | Refactored the form into smaller parts, and updated the tests for the place search                                                                                              | [`2af82fa`](https://github.com/AJC0520/ufound-it/commit/2af82fa) [`d58353e`](https://github.com/AJC0520/ufound-it/commit/d58353e)                                                                                                                                           |

## Where the AI was wrong

The examples above show what AI helped with. These show where it was wrong,
or where its output cost us time, and what we changed before it was merged.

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

**A search that got slower
([#258](https://github.com/AJC0520/ufound-it/issues/258),
[PR #269](https://github.com/AJC0520/ufound-it/pull/269)).**
Claude Code's first version of the word-by-word search matched each word in
MySQL with `LIKE '% word%'`, so a word could be found anywhere in a city
name. That cannot use an index, and a search for "oslo" went from 11 to
87 ms. We changed it to keep the places in memory, where matching a word
takes about a millisecond, and to search all the words in the comments with
one `FULLTEXT` query. Claude Code also suggested correcting misspelled
searches automatically. We wanted users to see the correction, so we show
"Did you mean …?" under the search box instead.

**A test that could not fail ([#274](https://github.com/AJC0520/ufound-it/issues/274)).** One of the AI's tests
checked that the form does not ask for a suggestion when places are found.
The mock it relied on would have hidden a wrong request, so the test passed
whatever the code did. It was removed before the commit. Many of our tests
are written with AI, and a test like this gives false confidence, so we now
ask what would make a test fail.

**Measurements that looked too good
([#332](https://github.com/AJC0520/ufound-it/issues/332)).**
Claude Code measured the search page's layout shift with a Playwright
script that delays each GraphQL answer. After the fix it reported 0 in
every run, but its shell loop had passed all the delays as one argument,
so nothing was delayed. Run again properly, the two causes in the issue
were gone, and it found a third: the footer being pushed off the screen
when the results load last. It then wrote an e2e test for the shift, but
`npm run test:e2e` uses the Vite dev server, which adds the CSS after the
first paint and shifts by itself. So the test measured Vite, not our
page, and was dropped. Numbers from AI need the same check as its code:
what would make them wrong?

**Acting without asking.** Sometimes, while working with Claude Code in
VS Code, it created a new branch without being asked. It was quick to undo,
but it is the kind of step AGENTS.md says to ask about, and it shows that
written rules do not always stop the tool.

## Downsides

AI made us faster, but it has costs we want to be honest about.

- **We learn less.** When the AI writes a hook or a SQL query, we read and
  understand it, but we do not struggle with it the way we would if we
  wrote it. Reading code is not the same as being able to write it. We try
  to write the parts we want to learn ourselves, and to ask the AI to
  explain rather than just fix.
- **We depend on the tool.** Parts of the code, such as the search's
  spelling matching, were written much faster with AI than we could have
  done alone. If the tool were gone, changing those parts would be slower.
  Short functions and comments that explain why help, but the dependence
  is real.
- **Confident mistakes.** The AI rarely says it is unsure. We have
  learned to ask "how do you know?" and "what would
  make this fail?", and to check claims against the source.
- **Tests written by the same tool as the code.** Many of our tests are
  AI-written. If the AI misunderstands what the code should do, the test
  can share the misunderstanding and still pass. The test that could not
  fail is one example. We review tests as carefully as code, and the e2e
  and axe tests check the app from the outside.
