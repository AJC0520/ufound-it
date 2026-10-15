# CI/CD

This page explains how our continuous integration (CI) and deployment (CD) work.

## Summary

- **CI is automated.** A GitHub Actions workflow checks every pull request and
  every push to `main`.
- **CD is automated.** Every push to `main` that passes the checks is deployed
  to the VM at http://your-vm.example.com/project2/.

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

| Step                   | What it checks                                        |
| ---------------------- | ----------------------------------------------------- |
| `actions/checkout`     | Fetches the code.                                     |
| `actions/setup-node`   | Installs Node.js 22 and caches npm downloads.         |
| `npm ci`               | Installs exactly the versions in `package-lock.json`. |
| `npm run lint`         | ESLint for the frontend and the backend.              |
| `npm run format:check` | Prettier formatting for the whole repository.         |
| `npm test`             | Vitest unit and component tests.                      |
| `npm run build`        | Type-checks and builds the frontend and the backend.  |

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
workflow uses `actions/setup-node`. Old builds pile up in
`~/actions-runner/_work`, so clear it if the disk fills up.

### What it does not do yet

- There are no end-to-end tests or API tests, because we have not chosen the
  tools yet. The backend has no `test` script, so `npm test` skips it.
- It does not run against a database. The Python import script in
  `backend/data` is not tested by CI.

## Merging

CI is one of two gates before a pull request can be merged into `main`. The
other is review. A pull request cannot be merged while CI is failing.

If CI fails, open the failed run from the pull request page, read the log of
the failed step, and fix it on your branch. Pushing a new commit starts a new
run, and also dismisses existing approvals.

## Continuous deployment

After `checks` passes on a push to `main`, a second job, `deploy`, deploys to
the VM. Pull requests only run `checks`. The deploy job starts from a fresh
checkout, so it installs and builds again before deploying.

`deploy` belongs to the GitHub environment `production`. GitHub lists every
deploy under _Deployments_ on the repository page, with the commit that is live
and a link to the site.

| Step                      | What it does                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`, `npm run build` | Installs and builds again, because the job starts from a fresh checkout.                                                                                                                           |
| Deploy frontend           | Replaces the contents of `/var/www/html/project2` with `frontend/dist`. Apache serves it at `/project2`.                                                                                           |
| Deploy backend            | Copies `backend/dist` to `/srv/ufound-it`, installs the backend's production dependencies there, copies the Node binary CI used, and restarts the service.                                         |
| Check the deployed site   | Calls `health` through Apache, then a real `sightings` query, then loads the start page. `health` does not touch the database, so only the second query catches a database that cannot be reached. |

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
- **Rolling back.** Revert the merge commit on `main` with a pull request. The
  revert is deployed like any other merge.
