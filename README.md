# T25-Project-2

Group project from the NTNU course IT2810 (Web Development), autumn 2026.

## Contents

1. [Running the Project](#running-the-project)
2. [Working in this repository](#working-in-this-repository)
3. [Project Description](#project-description)
4. [Planned Functionality](#planned-functionality)
5. [GraphQL API Design](#graphql-api-design)
6. [Stored User-Generated Data](#stored-user-generated-data)
7. [Technology Choices](#technology-choices)
8. [AI Usage](#ai-usage)

## Running the Project

To get a feel for how the application will look, you can run the project
locally. You need [Node.js](https://nodejs.org/) and npm installed. From the
repository root:

```bash
npm install
npm run dev
```

Then open the address Vite prints in the terminal, usually
http://localhost:5173. For this first submission there is no backend or
database to set up, because the app runs on example data stored in the
frontend. Other useful commands are `npm run build`, `npm run lint` and
`npm run test`.

## Working in this repository

`main` is protected — you cannot push to it directly. Work on a branch and
open a pull request:

```bash
git checkout -b my-feature
git push -u origin my-feature
```

Before a pull request can be merged:

1. **A group member must approve it.** You cannot approve your own pull
   request, and approvals from staff do not count — you review each other's
   code.
2. **Every review comment must be marked resolved.** Reply to each one, fix it
   or explain why not, then click _Resolve conversation_.
3. **Pushing new commits dismisses the approval**, so if you change something
   after being approved, ask for another review. This is deliberate: what was
   approved is what gets merged.

## Project Description

UFOund it is a web application for exploring reported UFO sightings. You can
see where people have observed UFOs, what the objects looked like and what the
observers wrote about them.

The data comes from the
[UFO Sightings dataset on Kaggle](https://www.kaggle.com/datasets/NUFORC/ufo-sightings),
which contains about 80,000 reports collected by the National UFO Reporting
Center (NUFORC). Each report has a date and time, city, state, country, the
shape of the object, how long the sighting lasted, a free text comment from the
observer, the date it was posted and the latitude and longitude of the
location.

We chose this topic because it is fun and a little unusual, and because the
dataset suits the requirements of the project well. The coordinates let us show
every sighting on a map, the comments give us real text to search in, and the
shapes and dates are natural things to sort and filter on. With 80,000 rows the
dataset is also large enough that searching, sorting and paging have to happen
on the server, which is what the course asks for.

For this first submission the application runs on a small set of hand written
example sightings stored in the frontend. There is no backend or database yet.

## Planned Functionality

**Featured sighting.** The landing page shows a featured sighting of the day
with its location on a map, its shape and the observer's comment.

**Search.** A search field finds sightings by city, shape or words in the
comment. The search is case insensitive and waits until the user stops typing
before it runs, so it does not send a request for every keystroke. This already
works on the example data.

**List view.** Search results are shown as a list where each sighting has a
small map, the location, date, shape, duration and comment. Clicking anywhere on
a sighting opens its detail page. Since a search can match thousands of
sightings, the list will either be split into pages or load more results as the
user scrolls. We have not decided which yet.

**Detail view.** Each sighting has its own page with a larger map that can be
dragged and zoomed, along with all the information about the report. The page
has its own URL, so a sighting can be shared or bookmarked.

**Sorting and filtering.** Results can be sorted by newest or oldest first, or
alphabetically by city or shape. The search and sort choices are kept in the
URL, so they are still there when the user returns from a detail page or
refreshes.

**Adding sightings.** Users will be able to report their own sightings, which
are then stored in the database and shown alongside the ones from the dataset.

Right now the search, sorting and filtering run in the browser on the example
data, so we can try out how it feels. In the finished version this will be
replaced by GraphQL queries against the backend, so that sorting and filtering
always cover the whole dataset and not only what has been loaded in the
browser.

## GraphQL API Design

The schema is in `backend/src/schema.ts`.

- `sighting(id)` returns one sighting, or null if it does not exist.
- `sightings(search, filter, sort, first, after)` returns a page of sightings
  with `totalCount` and `pageInfo`. Search matches city, shape and comments.
  Filters are shape, country, state and a date range. Sort is date (newest or
  oldest), city or shape. All of it runs in the database.
- `createSighting(input)` stores a user-submitted sighting and returns it with
  `userSubmitted: true`. The server checks required fields, text length,
  coordinate ranges and that the date is real and not in the future. Invalid
  input fails with code `BAD_USER_INPUT` and a `fieldErrors` list, so the form
  can show each message next to its field.

**Pagination: cursor based "load more".** With about 80,000 rows, `LIMIT/OFFSET`
gets slower the further you page, while a cursor continues from where the last
page ended. It also fits a "load more" button, so the client only downloads
what it shows, and Apollo Client can merge the pages into one list. The trade-off is that users cannot jump to a specific page.

## Stored User-Generated Data

The main data users create are their own sighting reports. A report will have
the same fields as the sightings in the dataset, which means location, date and
time, shape, duration and a comment. These are stored permanently in the
database.

We have not yet decided whether users will log in. Without accounts, reports
are stored without being tied to a user. With accounts, users could see and
manage their own reports, and we could later add comments or up votes on
sightings, which is an idea we would like to explore if there is time.

## Technology Choices

The frontend is built with React, TypeScript and Vite. React Router handles
navigation between the search page and the detail pages. Maps are made with
Leaflet through react-leaflet, using map tiles from OpenStreetMap, which is free
and needs no API key.

The backend will be a Node.js server written in TypeScript with a GraphQL API.
We plan to use Apollo Server on the backend and Apollo Client in the frontend,
since Apollo is well documented and handles caching of query results for us.
For the database we are leaning towards MySQL, but this is not final. The
backend and database will run directly on the course virtual machine, without
Docker.

We will test components with Vitest and React Testing Library, and add end to
end tests and API tests as the application grows. ESLint and Prettier keep the
code consistent, and every pull request is reviewed by another group member
before it is merged into main.

## Running the backend against the VM database

The backend reads its database settings from `backend/.env`, which is not
committed. To run it locally against the database on the course VM:

1. Open an SSH tunnel and keep the terminal open. `ssh -L 3306:localhost:3306 <user>@your-vm.example.com`
   (needs NTNU network or VPN).
2. Copy `backend/.env.example` to `backend/.env` and fill in `DB_PASSWORD` and
   `DB_NAME`
3. Run `npm run dev:backend`.

On the VM the same `.env` file is used with `DB_HOST=localhost`, and the
backend is started with `npm run start -w backend`.

## AI Usage

We use AI coding assistants, mainly Claude Code, to generate code, fix bugs and
quality check what we have written. We treat the output as a suggestion and not
as finished work. Everything the AI produces is read through and understood by
the person who uses it before it is committed, and we change or rewrite it when
it does not fit the project.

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
