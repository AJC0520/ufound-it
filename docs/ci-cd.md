# CI/CD

This page explains how our continuous integration (CI) and deployment (CD) work.

## Summary

- **CI is automated.** A GitHub Actions workflow checks every pull request and
  every push to `main`.
- **CD is automated.** Every push to `main` that passes the checks is deployed
  to the VM at <http://your-vm.example.com/project2/>.

## Continuous integration

The workflow is defined in [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml).

### When it runs

- On every pull request that targets `main`.
- On every push to `main`

When a new commit is pushed to a branch that has an ongoing older run, the older run gets cancelled. (`concurrency` in the workflow). This saves runner time
and energy, and only the latest commit matters anyway.

### What it does

The workflow has one job, `checks`. It runs on our
[self-hosted runner](#the-self-hosted-runner) and performs these steps in order. The job stops at the first step that fails.

| Step                          | What it checks                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `actions/checkout`            | Fetches the code.                                                                                                                         |
| `actions/setup-node`          | Installs Node.js 22. Kept in the runner's tool cache, so it is not downloaded again.                                                      |
| `npm ci --prefer-offline`     | Installs exactly the versions in `package-lock.json`, from npm's download cache (`~/.npm`) on the VM when it has them.                    |
| Lint                          | ESLint for the frontend and the backend. Only files that changed since the last run are checked again (cache in `~/.cache/ufound-it-ci`). |
| Check formatting              | Prettier formatting for the whole repository, with a cache like the lint step.                                                            |
| `npm test`                    | Frontend (Vitest) and backend (node --test) tests.                                                                                        |
| `npm run build`               | Type-checks and builds the frontend and the backend.                                                                                      |
| Install Playwright's Chromium | Downloads the browser for the e2e tests. Kept between runs, so only downloaded again when Playwright is upgraded.                         |
| End-to-end tests              | `npm run test:e2e`: Playwright in Chromium, with GraphQL mocked. Includes the axe accessibility checks.                                   |
| Upload the e2e report         | Only when the e2e tests fail. The report is under _Artifacts_ on the run's page, with a screenshot of each failure. Deleted after 7 days. |
| Upload the build for deploy   | Only on `main`. Hands the tested build to the `deploy` job. Deleted after a day.                                                          |

### The self-hosted runner

The school's GitHub Enterprise server provides no hosted runners, so
the jobs run on a runner installed on our group's VM.

**Setup.** A repository admin adds the runner under _Settings > Actions >
Runners > New self-hosted runner_ and runs the commands GitHub shows on the VM.
The registration token is single-use and must never be committed. The runner
lives in `~/actions-runner` and runs as a systemd service, so it survives
reboots (`sudo ./svc.sh install` and `sudo ./svc.sh start`).

**If a CI run never starts**, the runner is probably down, because jobs stay
queued instead of failing. Check that the VM is on, then run
`sudo ./svc.sh status` in `~/actions-runner`.

**Good to know.** Node.js is not preinstalled on the runner, which is why the
workflow uses `actions/setup-node`. The runner keeps its files between runs,
so the workflow reuses them instead of GitHub's cache: npm's download cache
(`~/.npm`), Playwright's Chromium (`~/.cache/ms-playwright`) and the ESLint
and Prettier caches (`~/.cache/ufound-it-ci`). Each can be deleted at any
time; the next run is just slower. Checkout deletes ignored files and `npm ci`
deletes `node_modules`, so caches inside the work folder would not survive. Old builds pile up in
`~/actions-runner/_work`, so clear it if the disk fills up. Chromium's system
libraries must be installed once by hand, see
[One-time setup on the VM](#one-time-setup-on-the-vm).

**If the e2e tests fail in CI but pass locally,** download the report under
_Artifacts_ on the run's page, unzip it and run
`npx -w frontend playwright show-report <folder>`. If the log says _Host system
is missing dependencies_, Chromium's system libraries are missing on the VM.

### What it does not do yet

- It does not run against a database. The API tests that need one
  (`backend/src/schema.db.test.ts`) skip themselves in CI, and the Python import
  script in `backend/data` is not tested by CI.

## Merging

CI is one of two gates before a pull request can be merged into `main`. The
other is review. A pull request cannot be merged while CI is failing.

If CI fails, open the failed run from the pull request page, read the log of
the failed step, and fix it on your branch. Pushing a new commit starts a new
run, and also dismisses existing approvals.

## Continuous deployment

After `checks` passes on a push to `main`, a second job, `deploy`, deploys to
the VM. Pull requests only run `checks`. The deploy job deploys the files
`checks` built and tested, passed on as an artifact, so it does not install or
build again.

`deploy` belongs to the GitHub environment `production`. GitHub lists every
deploy under _Deployments_ on the repository page, with the commit that is live
and a link to the site.

| Step                        | What it does                                                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions/download-artifact` | Gets the build from `checks` into the runner's temp folder, which is emptied before every job.                                                                                                     |
| Deploy frontend             | Replaces the contents of `/var/www/html/project2` with `frontend/dist`. Apache serves it at `/project2`.                                                                                           |
| Deploy backend              | Copies `backend/dist` to `/srv/ufound-it`, installs the backend's production dependencies there, copies the Node binary CI used, and restarts the service.                                         |
| Check the deployed site     | Calls `health` through Apache, then a real `sightings` query, then loads the start page. `health` does not touch the database, so only the second query catches a database that cannot be reached. |

The backend runs from `/srv/ufound-it` and not from the runner's work folder,
because the next CI run, including one for a pull request, wipes that folder.
Runs on `main` are never cancelled, so a deploy is not stopped halfway. A
second merge waits for the first run to finish.

### One-time setup on the VM

The workflow needs a few things that only an account with `sudo` can set up.
This is done once. The files are in [`deploy/`](../deploy). The commands
assume the runner runs as `deploy`; change the user in the service and
sudoers files if it does not.

1. **Folders the runner can write to.**

   ```bash
   sudo mkdir -p /var/www/html/project2 /srv/ufound-it/backend
   sudo chown -R deploy: /var/www/html/project2 /srv/ufound-it
   ```

2. **The backend's database settings.** Create `/srv/ufound-it/backend/.env`
   from `backend/.env.example` with the real password. CI never touches this
   file, and it must never be committed.

   ```bash
   sudo -u deploy nano /srv/ufound-it/backend/.env
   chmod 600 /srv/ufound-it/backend/.env
   ```

3. **The backend service.**

   ```bash
   sudo cp deploy/ufound-it-backend.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable ufound-it-backend
   ```

   It starts on the first deploy, once CI has put the files in place.

4. **Permission for the runner to restart it,** and nothing else.

   ```bash
   sudo visudo -f /etc/sudoers.d/ufound-it
   ```

   Paste the line from `deploy/sudoers-ufound-it`. `visudo` checks the syntax
   before saving, so a typo cannot lock anyone out of `sudo`.

5. **The Apache proxy for `/project2/graphql`.**

   ```bash
   sudo a2enmod proxy proxy_http
   sudo cp deploy/apache-ufound-it.conf /etc/apache2/conf-available/ufound-it.conf
   sudo a2enconf ufound-it
   sudo systemctl reload apache2
   ```

6. **System libraries for Chromium,** for the end-to-end tests. CI downloads
   the browser itself, but the libraries it needs come from `apt`, which needs
   `sudo`. Run this **on the VM** (`ssh your-vm.example.com`), after the
   workflow has run once, so Node.js and the code are in the runner's work
   folder. It uses the runner's Node.js, since Node.js is not installed on the
   VM itself, and stops before `sudo` if either folder is missing:

   ```bash
   RUNNER=~deploy/actions-runner/_work
   NODE_BIN=$(ls -d "$RUNNER"/_tool/node/22*/x64/bin | tail -n 1)
   cd "$RUNNER/T25-Project-2/T25-Project-2" && test -n "$NODE_BIN" &&
     sudo env PATH="$NODE_BIN:$PATH" npx -w frontend playwright install-deps chromium
   ```

   Run it again if the e2e step fails with _Host system is missing
   dependencies_, which can happen after a Playwright upgrade.

### Database migrations

CI never changes the database. A change to an existing database is a file in
`backend/db-design/migrations/`, run once by hand on the VM **before** merging
the code that needs it. The app user cannot change tables, so it runs as root:

```bash
sudo mysql project_2_db < backend/db-design/migrations/001-add-comments-fulltext.sql
```

`create-tables.sql` already includes every migration, so a new database needs
none of them.

### If a deploy fails

- **`sudo: a password is required`** means step 4 is missing or the command in
  the workflow no longer matches the sudoers line exactly.
- **The site check fails.** Read the service status at the end of the log, or
  run `journalctl -u ufound-it-backend -n 50` on the VM. A wrong or missing
  `.env` is the usual cause.
- **`Access denied for user 'project_2_app'`** means the password in
  `/srv/ufound-it/backend/.env` does not match the one MySQL has for that user.
  Fix the file, then run `sudo systemctl restart ufound-it-backend`. The backend
  only reads `.env` when it starts.
- **The site is broken after a deploy,** even though the run is green. See
  [Rolling back a bad deploy](#rolling-back-a-bad-deploy).

### Rolling back a bad deploy

The site check only tests that the backend answers, can read from the database
and that the start page loads, so a merge can pass it and still break another
page. Rolling back puts the
last good version back on the VM. There are two ways, and you usually do both:
the first to get the site working within minutes, the second so the next merge
does not deploy the broken code again.

**1. Redeploy the last good commit (fast).**

1. Open _Deployments_ on the repository page, or the `production` environment.
   It lists every deploy with its commit. Find the last one before the bad
   merge.
2. Open the `CI/CD` run on `main` for that commit in the _Actions_ tab and
   click _Re-run all jobs_.
3. A re-run builds and deploys the commit of the original run, not the latest
   `main`. When the `deploy` job is green, the old version is live again.
   Re-run **all** jobs, not just `deploy`: the build it deploys is deleted
   after a day, and only a new `checks` run makes it again.

This only works for deploys from run #73 onward. Earlier runs (listed as `CI`)
have no `deploy` job and no `production` deployment, and runs before #70 did
not deploy at all, so there is nothing to re-run. For anything older, use step
2 alone.

Re-running does not change `main`, so the bad commit is still there and the
next merge deploys it again. Always follow up with step 2. GitHub also only
re-runs runs from the last 30 days; for anything older, use step 2 alone.

**2. Revert the merge on `main` (permanent).**

1. Open the merged pull request that caused the problem and click _Revert_.
   GitHub creates a new branch and a pull request that undoes the merge.
2. Review and merge it like any other pull request. The merge is deployed as
   usual.

Without the button, the same can be done from the command line. `-m 1` tells
Git to undo the merge relative to `main` before it:

```bash
git switch main && git pull
git switch -c revert-<pr-number>
git revert -m 1 <merge-commit-sha>
git push -u origin revert-<pr-number>
```

To bring the change back later, fix it on a new branch and merge that. Merging
the old branch again does nothing, because Git considers its commits already
merged; revert the revert commit first if you want to reuse them.

**What a rollback does not undo.** Only the code on the VM changes. These stay
as the bad version left them and have to be fixed by hand if they were part of
the problem:

- **The database.** Rows the bad version wrote stay, and schema changes run by
  hand on the VM are not reverted. If the old code no longer matches the
  schema, undo the schema change or fix forward instead of rolling back.
- **`/srv/ufound-it/backend/.env`** and the one-time setup (service, sudoers,
  Apache). CI never changes these.
- **Pages already open in a browser.** They keep the old JavaScript until
  reloaded and may fail to load a page they have not visited yet, because the
  deploy replaced its file. A reload fixes it.

**Check the rollback.** The newest entry under _Deployments_ should be the
commit you rolled back to, and the site should work again. If the `deploy` job
itself fails or never starts, the runner is the problem, not the code; see
[If a CI run never starts](#the-self-hosted-runner).
