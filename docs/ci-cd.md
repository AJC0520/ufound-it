# CI/CD

- **CI:** a GitHub Actions workflow checks every pull request to `main` and
  every push to `main`.
- **CD:** every push to `main` that passes the checks is deployed to
  <http://your-vm.example.com/project2/>.

The workflow is [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml).
Database changes are not part of it; see
[Database migrations](database.md#database-migrations).

## Continuous integration

A new commit on a pull request cancels the run still in progress for it, which
saves runner time and energy. Runs on `main` are never cancelled, so a deploy
is not stopped halfway.

The `checks` job runs these steps in order and stops at the first that fails:

| Step                          | What it does                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `actions/checkout`            | Fetches the code.                                                                             |
| `actions/setup-node`          | Installs Node.js 22, kept in the runner's tool cache.                                         |
| `npm ci --prefer-offline`     | Installs exactly what `package-lock.json` says, from npm's cache on the VM when it can.       |
| Lint                          | ESLint for the frontend and backend. Only files changed since the last run are checked again. |
| Check formatting              | Prettier for the whole repository, cached like the lint step.                                 |
| `npm test`                    | Frontend (Vitest) and backend (node --test) tests.                                            |
| `npm run build`               | Type-checks and builds the frontend and backend.                                              |
| Install Playwright's Chromium | Kept between runs, so only downloaded again when Playwright is upgraded.                      |
| End-to-end tests              | `npm run test:e2e`, with GraphQL mocked. Includes the axe accessibility checks.               |
| Upload the e2e report         | Only when the e2e tests fail. Under _Artifacts_ on the run's page for 7 days.                 |
| Upload the build for deploy   | Only on `main`. Hands the tested build to the `deploy` job, kept for a day.                   |

The `checks` job does not run against a database: `backend/src/schema.db.test.ts`
skips itself, and the Python import script is not tested in CI. The tests that
use the real backend and database run after the deploy instead
([below](#end-to-end-tests-against-the-live-site)).

**Merging.** A pull request needs both a passing `checks` run and an approving
review. If CI fails, open the failed step's log from the pull request, fix it
on your branch and push. A new push starts a new run and dismisses approvals.

### The self-hosted runner

The school's GitHub Enterprise server has no hosted runners, so the jobs run on a
runner on our VM.

- **Setup.** A repository admin adds it under _Settings > Actions > Runners >
  New self-hosted runner_ and runs the commands shown on the VM. The
  registration token is single-use and must never be committed. The runner
  lives in `~/actions-runner` and runs as a systemd service
  (`sudo ./svc.sh install`, then `sudo ./svc.sh start`).
- **If a run never starts,** the runner is probably down, since jobs wait
  instead of failing. Check that the VM is on and run `sudo ./svc.sh status`
  in `~/actions-runner`.
- **Caches.** The runner keeps its files between runs, so the workflow reuses
  them instead of GitHub's cache: `~/.npm`, `~/.cache/ms-playwright` and
  `~/.cache/ufound-it-ci` (ESLint and Prettier). They live outside the work
  folder because checkout and `npm ci` wipe it. Each can be deleted; the next
  run is just slower. Clear `~/actions-runner/_work` if the disk fills up.
- **If e2e tests fail in CI but pass locally,** download the report from
  _Artifacts_, unzip it and run
  `npx -w frontend playwright show-report <folder>`. _Host system is missing
  dependencies_ means Chromium's system libraries are missing (setup step 6).

## Continuous deployment

After `checks` passes on `main`, the `deploy` job deploys the build `checks`
tested, without installing or building again. It belongs to the GitHub
environment `production`, so _Deployments_ on the repository page lists each
deploy, the live commit and the site.

| Step                        | What it does                                                                                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions/download-artifact` | Gets the build into the runner's temp folder, which is emptied before every job.                                                                                                                                                                                              |
| Deploy frontend             | Replaces `/var/www/html/project2` with `frontend/dist`. Apache serves it at `/project2`.                                                                                                                                                                                      |
| Deploy backend              | Copies `backend/dist` to `/srv/ufound-it`, installs production dependencies, copies the Node binary CI used, and restarts the service.                                                                                                                                        |
| Check the deployed site     | Calls `health` through Apache, then a real `sightings` query (only that one reaches the database), then loads the start page. It also checks the `Cache-Control` headers (setup step 5), and that GraphQL comes back gzipped when asked with Apollo Client's `Accept` header. |

The backend runs from `/srv/ufound-it` because the next CI run wipes the
runner's work folder. A second merge waits for the first deploy to finish.

### End-to-end tests against the live site

After `deploy`, the `e2e-live` job runs `npm run test:e2e:real` (the tests in
`frontend/e2e-real/`) against <http://localhost/project2/> on the VM, through
Apache, with the real backend and database. They are the only tests that use
the frontend, API and database together. The site is already live when they
run, so a failure here means looking at the site and maybe rolling back
([below](#rolling-back-a-bad-deploy)). The report is attached to the run as
`playwright-report-live`.

**Why not on pull requests.** The runner could start a pull request's backend
against the live database and run the tests before the merge. We chose not to:

- Code that nobody has reviewed yet would run with the production database
  password. Now only reviewed code on `main` gets it.
- Every push to a pull request would write to the production database, and
  use up the hourly limits on new users and submissions.
- Each backend caches filter counts for an hour, and only its own writes
  clear the cache, so the live site's counts would be stale after every run.

Instead, run `npm run test:e2e:real` locally before asking for review when a
change touches the API, the database queries or the pages they feed (see
[CONTRIBUTING.md](../CONTRIBUTING.md#pull-requests)). With `backend/.env`
pointing at the VM's database, it tests your branch's code against the same
data.

| Step                          | What it does                                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Checkout, Node.js, `npm ci`   | The tests and Playwright, which the build artifact doesn't have.                                                  |
| Install Playwright's Chromium | As in `checks`.                                                                                                   |
| Copy the database settings    | `sudo cat` of the backend's `.env` into the runner's temp folder, readable only by the runner (setup step 4).     |
| End-to-end tests              | One test at a time. One submits, edits and deletes a sighting, then deletes its anonymous user from the database. |
| Delete the database settings  | Always, also when the tests fail.                                                                                 |

Each run creates and deletes one user and one sighting, which counts toward
the per-address limits on new users and submissions (30 an hour each,
`backend/src/rate-limit.ts`).

### The backend on the VM

- **Status and logs:** `sudo systemctl status ufound-it-backend` and
  `journalctl -u ufound-it-backend -n 50`.
- **Settings:** `/srv/ufound-it/backend/.env`, readable with `sudo`. The
  variables are listed in `backend/.env.example`. The database password is
  also in `~/.config/project_2/mysql.cnf` for the account that ran the
  install script.
- **Start it by hand** instead of through the service:
  `cd /srv/ufound-it/backend && /srv/ufound-it/node --env-file=.env dist/index.js`.

### One-time setup on the VM

Needs `sudo`, done once. The files are in [`deploy/`](../deploy). The commands
use `<runner-user>`, the account the CI runner runs as. It must match the
`User=` line in `deploy/ufound-it-backend.service` and the user in
`deploy/sudoers-ufound-it`.

1. **Folders the runner can write to:**

   ```bash
   sudo mkdir -p /var/www/html/project2 /srv/ufound-it/backend
   sudo chown -R <runner-user>: /var/www/html/project2 /srv/ufound-it
   ```

2. **The backend's database settings.** Create `/srv/ufound-it/backend/.env`
   from `backend/.env.example` with the real password. CI never touches it,
   and it must never be committed.

   ```bash
   sudo -u <runner-user> nano /srv/ufound-it/backend/.env
   chmod 600 /srv/ufound-it/backend/.env
   ```

3. **The backend service.** It starts on the first deploy.

   ```bash
   sudo cp deploy/ufound-it-backend.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable ufound-it-backend
   ```

4. **Permission for the runner to restart the service, read its status and
   read its `.env`** (for the e2e tests' cleanup), and nothing else. Paste the
   line from `deploy/sudoers-ufound-it`; `visudo` checks the syntax, so a typo
   cannot lock anyone out of `sudo`. When the line changes, paste it again.

   ```bash
   sudo visudo -f /etc/sudoers.d/ufound-it
   ```

5. **Apache headers and the proxy for `/project2/graphql`:**

   ```bash
   sudo a2enmod headers proxy proxy_http
   sudo cp deploy/apache-ufound-it.conf /etc/apache2/conf-available/ufound-it.conf
   sudo a2enconf ufound-it
   sudo systemctl reload apache2
   ```

   The config is installed once by hand. To apply an update to an already
   provisioned VM, repeat these commands; the workflow checks the headers
   after deployment and fails if the running Apache config does not match.

   Fingerprinted files under `/project2/assets/` are cached for one year and
   marked `immutable`. The `/project2/` app entry page is revalidated on each
   use, and GraphQL responses use `no-store`.

   Verify the deployed headers on the VM (or any machine that can reach the
   site). The deployment workflow also checks these headers after each deploy:

   ```bash
   curl -fsSI http://localhost/project2/ | grep -i '^Cache-Control:'
   asset=$(find /var/www/html/project2/assets -maxdepth 1 -type f -name '*.js' -print -quit)
   curl -fsSI "http://localhost/project2/assets/$(basename "$asset")" | grep -i '^Cache-Control:'
   curl -sS -D - -o /dev/null http://localhost/project2/graphql \
     -H 'content-type: application/json' --data '{"query":"{ health }"}' |
     grep -i '^Cache-Control:'
   ```

   The expected policies are `no-cache, must-revalidate` for the app entry,
   `public, max-age=31536000, immutable` for a fingerprinted asset, and
   `no-store` for GraphQL.

6. **System libraries for Chromium** (for the e2e tests). Run on the VM after
   the workflow has run once, since it uses the runner's Node.js and code. It
   stops before `sudo` if either folder is missing. Run it again if a
   Playwright upgrade brings back _Host system is missing dependencies_.

   ```bash
   RUNNER=~<runner-user>/actions-runner/_work
   NODE_BIN=$(ls -d "$RUNNER"/_tool/node/22*/x64/bin | tail -n 1)
   cd "$RUNNER/T25-Project-2/T25-Project-2" && test -n "$NODE_BIN" &&
     sudo env PATH="$NODE_BIN:$PATH" npx -w frontend playwright install-deps chromium
   ```

### If a deploy fails

- **`sudo: a password is required`:** step 4 is missing, or the workflow's
  command no longer matches the sudoers line exactly. In `e2e-live`, the
  sudoers line on the VM is probably older than the one in `deploy/`.
- **The site check fails:** read the service status at the end of the log, or
  run `journalctl -u ufound-it-backend -n 50` on the VM. Usually `.env` is
  wrong or missing.
- **`Access denied for user 'project_2_app'`:** the password in
  `/srv/ufound-it/backend/.env` doesn't match MySQL's. Fix it, then run
  `sudo systemctl restart ufound-it-backend`, since `.env` is only read at
  start.
- **The run is green but the site is broken:** roll back (below).

## Rolling back a bad deploy

The site check only tests that the backend answers, reads the database and
that the start page loads, so a merge can pass it and still break a page.
Usually do both steps: the first fixes the site in minutes, the second stops
the next merge from deploying the bad code again.

**1. Redeploy the last good commit (fast).** Under _Deployments_ (or the
`production` environment), find the last deploy before the bad merge. Open its
`CI/CD` run in _Actions_ and click _Re-run all jobs_. **All** jobs, not just
`deploy`, since the build it deploys is deleted after a day. The re-run
deploys that run's commit, not the latest `main`.

This works for runs from #73 on and within GitHub's 30-day re-run limit.
Older runs (listed as `CI`) have no `deploy` job; use step 2 alone.

**2. Revert the merge on `main` (permanent).** Click _Revert_ on the merged
pull request, then review and merge the new pull request as usual. Or from the
command line, where `-m 1` undoes the merge relative to `main` before it:

```bash
git switch main && git pull
git switch -c revert-<pr-number>
git revert -m 1 <merge-commit-sha>
git push -u origin revert-<pr-number>
```

To bring the change back later, fix it on a new branch. Merging the old branch
again does nothing, since Git sees its commits as merged; revert the revert
first to reuse them.

**What a rollback does not undo:**

- **The database.** Rows the bad version wrote stay, and hand-run schema
  changes are not reverted. If the old code no longer fits the schema, undo
  the schema change or fix forward instead.
- **`/srv/ufound-it/backend/.env` and the one-time setup.** CI never changes
  them.
- **Open browser tabs** keep the old JavaScript and may fail to load pages
  whose files the deploy replaced, until reloaded.

**Check it.** The newest entry under _Deployments_ should be the commit you
rolled back to, and the site should work. If `deploy` fails or never starts,
the runner is the problem, see [The self-hosted runner](#the-self-hosted-runner).
