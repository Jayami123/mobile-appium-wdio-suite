# P3 OpenTodo lane 1: evidence and running log

Branch `feat/2026-12-06-p3-ot-lane1`. Plan note: docs/plans/2026-12-06-p3-ot-lane1.md. No credential value appears in this
file: only statuses, field names, file names, counts and timings.

## Runs

| Run         | Head    | Kind               | Result                          | Notes                                   |
| ----------- | ------- | ------------------ | ------------------------------- | --------------------------------------- |
| 47572533923 | a762d6c | discovery (1 of 1) | all jobs green, probes recorded | artifact p3-ot-l1-discovery-47572533923 |

Budget used: discovery 1 of 1, counted 0 of 5, void 0, extra 0 of 2.

## Discovery findings (run 47572533923, artifact p3-ot-l1-discovery-47572533923)

Environment and proxy path (CI, answered):

- The harness override reached the container: `OPENTODO_PUBLIC_URL=http://10.0.2.2:18082` on the harness-up step; the seed
  held `publicUrl http://10.0.2.2:18082` and `baseUrl http://127.0.0.1:8082`. Sign-in through the proxy worked (proxy log:
  `POST /api/v1/auth/login 200`), so the origin check passes. Stop S2 not needed.
- Root works: `scripts/ci/ot-root.sh` then `adb shell id` showed uid=0 on the first try (opentodo/root.log).
- SP-5 (root read of the data directory): answered, root lists `/data/data/app.opentodo` (1053 files; the first 200 names
  logged were all `cache/WebView/...`). The probe that named the files holding the cookie name and the seeded title failed
  (TEST BUG below), so SP-4 stays open; the cases carry a positive control instead.
- Task list after sign-in (opentodo/run/009): a row is a ToggleButton "Complete task" followed by a Button named by the
  task title. The seeded title was displayed 102 ms after the task list settled (it was seeded before sign-in).
- Add-task dialog (011): Dialog "Add a task" with an EditText (hint "Add a task…"), Button "Close", and a submit Button
  "Add task". The bottom bar Button "Add task" opens it. Back closes the keyboard only, not the dialog (012).
- After the forged `opentodo://sso?code=…&state=…` link the proxy saw `POST /api/v1/sync` and `GET /api/v1/task-pages`
  only, no request to `/api/v1/auth/oidc/app-session` (the redeem route, SystemSignIn.kt:22 at v1.11.0).
- Status check cadence: the page calls `GET /api/v1/auth/status` on page load (twice within 1 s of the first load) and
  again after sign-in. In 60 s idle in the foreground the only request was `GET /api/v1/task-pages` at +44 s. The
  background and resume part of the probe did not run (TEST BUG below), so the resume trigger is still unknown.
- Offline block (013): with the proxy refusing connections for 15 s, the dialog layer was still on screen; no offline
  banner could be seen in that dump because the add dialog was open.
- Replies recorded as status only: add member to a project answered 202 `{pending}` for a user who shares nothing yet,
  role change before acceptance 404, public link create with `rights: "read"` 400 (rights is `view` or `tick`, api.md
  "Public links"), memberB reading or patching the owner's task 404, deactivate memberB 403 and sign-out-everywhere 403.

## Labelled failures from the discovery run (all TEST BUG, each with its source)

1. Cookie writes without a body (`sign-out-everywhere`, `deactivate`) answered 403. Root cause: api.md:76, a cookie write
   with no Origin is accepted only when it declares a JSON body, otherwise 403 `bad_origin`. Fix: rest.ts sends `{}` for
   a bodiless cookie write (unit test in rest.test.ts).
2. `dumpsys window windows | grep -E mCurrentFocus` made adb shell fail, which ended three probes. Root cause: grep exits 1
   when it matches nothing and `adb shell` reports that as failure. Fix: foreground.ts reads the whole `dumpsys window`
   and parses it in the runner; data-scan.ts and the specs end their grep commands with `; true`.
3. The task row could not be tapped after the add dialog because Back left the dialog open (stale-node lesson of the
   Artefact lane). Fix: no spec closes a dialog with Back; every selector is scoped to its container.
4. Public link creation answered 400: `rights` must be `view` or `tick` (api.md "Public links").

## Decisions applied

D1 to D17 as in the plan note. Deviations: (a) src/mobile/prepare.test.ts guard lists root-cli.ts as a third file that
calls enableAdbRoot (one commit); (b) a fourth job `ot-l1-account` splits SESS-004 and SESS-005 out of `ot-l1-sess` so a
job stays well under the 840 s command cap; (c) the seeded password lives in seed.json, secrets.json is only a fallback.

## Routes used (OpenTodo v1.11.0, api.md and openapi.json)

`GET /api/v1/auth/status`, `POST /api/v1/auth/login`, `POST /api/v1/auth/reauth`, `GET/POST /api/v1/tasks`,
`GET/PATCH/DELETE /api/v1/tasks/{id}`, `DELETE /api/v1/tasks/{id}/purge`, `POST /api/v1/projects`,
`DELETE /api/v1/projects/{id}` and `/purge`, `POST /api/v1/projects/{id}/members`,
`PATCH /api/v1/projects/{id}/members/{userId}`, `GET /api/v1/me/member-invitations`,
`POST /api/v1/me/member-invitations/{id}/accept`, `POST/GET /api/v1/projects/{id}/public-links`,
`DELETE /api/v1/projects/{id}/public-links/{linkId}`, `GET /api/v1/public/{token}`,
`POST /api/v1/me/sign-out-everywhere`, `POST /api/v1/me/password`, `POST /api/v1/users/{id}/deactivate` and `/reactivate`.
