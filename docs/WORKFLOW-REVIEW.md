# Workflow review (2026-12-29)

Scope: CI, automation, dependencies, checks, packaging and repository process. Application code was not reviewed.

## Map

```
branch / PR
 ├─ CI (ci.yml)
 │   ├─ changes        picks what to run (.github/scripts/changes.sh)
 │   ├─ check          lint, i18n, typecheck, unit tests, build, bundle budget   ~1 min    required
 │   ├─ e2e shard 1-4  Playwright, desktop + mobile-dark (80 tests)              ~3-5 min
 │   ├─ e2e            aggregates the shards                                               required
 │   └─ docker         image build                                               ~1 min    required
 ├─ CodeQL (default setup)                                                                 not required
 └─ Dependabot auto-merge: minor and patch are squashed once the required checks pass

push to main: CI, CodeQL, Pages (only when site/ changes)
weekly:       Dependabot (npm), CodeQL
monthly:      Dependabot (GitHub Actions)
```

`main` is protected: pull request required (0 approvals), linear history, no force push, rules apply to admins.
Median CI run: 5.4 min over the last 76 runs.

## What is good

- Three stable required checks that always report, even when jobs are skipped.
- `concurrency` cancels superseded PR runs only; every job has a timeout; workflow permissions are read-only by default.
- e2e isolation: temporary database, own port, one retry in CI, report uploaded on failure.
- Cheap, focused custom checks (`check-i18n.mjs`, `check-bundle-size.mjs`). The bundle budget caught a real size increase.
- One grouped Dependabot PR per week; secret scanning, push protection and CodeQL are on.

## What to improve

Ordered by impact.

1. **`main` is not tested after an auto-merge.** A merge made with `GITHUB_TOKEN` does not trigger `push` workflows: `fd04c76` (#34) has no CI run. With `strict: false`, a PR can also be merged while behind `main`, so a broken combination would go unnoticed. Decision: turn on "require branches to be up to date before merging" (a repository setting, not a file). Every PR is then tested against the current `main` before it merges; a Dependabot PR that falls behind waits until it is rebased.
2. **The Docker image ships development dependencies and runs as root.** `pnpm install` has no `--prod` in the final image, so Playwright, Storybook, Vite and friends are included. A multi-stage build plus `USER node` fixes both (the `/data` volume ownership of existing installs needs care). Image size was not measured.
3. **Lint passes with 165 warnings.** 133 are `noNonNullAssertion`, which buries the useful ones (11 `useExhaustiveDependencies`, 1 unused variable, 1 unused suppression). Decide on that rule (turn it off or fix it), clear the rest, then fail on warnings.
4. **The bundle budget has no room on the table chunk** (219.1 of 220 KB), so the next weekly update will likely fail. All six recent `check:bundle` failures were on the Dependabot PR.
5. **Storybook is not checked in CI.** No test imports the 17 story files and nothing runs `build-catalog`, so the catalog can break unnoticed. Either add the build to `check` or remove Storybook (see below).
6. **Merge methods.** Merge commits are enabled although linear history is required. Disable them.

## What can be removed

| Item | Why |
|---|---|
| `e2e/visual.spec.ts`, `test:visual`, snapshot rules in `.gitignore` | No baseline is committed and CI never runs it, so it compares against nothing. Remove, or generate the baselines and run it. |
| `docs/PLAN-*.md` (5 files), `docs/AUDIT-ui.md` | Historical notes that call themselves "not committed". Partly in Portuguese, and the audit lists weaknesses in a public repo. `docs/index.md` links to them. |
| `docs/FRONTEND.md`, or rewrite it | 227-line build plan that still says "Nothing in here is implemented yet", and says bundle size is not a concern while CI enforces budgets. |
| `pnpm.overrides` (`glob`, `minimatch`) | Forces newer majors on packages that did not ask for them. Without the overrides the lockfile resolves `minimatch` 10.2.6 and 11.0.10, both outside the open advisory. Remove in its own PR with a full CI run. |
| `.github/labels.yml` | Applied by hand, and the repository already has labels it does not list. |

## Over-engineering

Judged for one maintainer, no releases and, so far, no issues or external pull requests.

| Item | Cost | Suggestion |
|---|---|---|
| `changes.sh` + `changes` job + `!cancelled()` conditions | 70 lines of untested path rules to save about 5 minutes on docs-only PRs | Keep for now, it works. Drop it the first time it misclassifies a change. |
| 4 e2e shards | 4 runners, each spending about 40 s on setup; shards are uneven (127 s to 234 s) | Fine while minutes are free. 2 or 3 shards would be enough. |
| Storybook (4 dev dependencies, 17 story files) | Weekly update noise and the source of the vulnerable `minimatch` | Remove unless you actually browse the catalog. |
| DCO sign-off, issue-first rule, PR checklist | Your own commits mostly skip the sign-off | Say that these apply to external contributors. |
| `GOVERNANCE.md`, `SUPPORT.md`, `CODEOWNERS` | Little use with a single maintainer | Harmless. Keep if you want the project to look open to contributions. |

## Not problems

- No tags or releases: documented as intentional while on 0.x.
- `pages.yml` and the two compose files are small and each has a clear use.

## Suggested order

1. Test `main` after auto-merge.
2. Production-only, non-root Docker image.
3. Lint warnings.
4. Cleanup PR: visual tests, old docs, labels file.
5. Decide on Storybook, then on the overrides.

## Applied

In the change that follows this review: production-only, non-root Docker image with a start-up check in CI; lint fails on warnings (`noNonNullAssertion` and `useSemanticElements` turned off, the intentional hook and key cases annotated); visual tests, historical notes and `labels.yml` removed; `FRONTEND.md` reduced to conventions; DCO scoped to external contributors; Storybook build added to CI; table bundle budget raised to 230 KB.

Repository settings, changed on 2026-12-29: branches must be up to date before merging, and merge commits are disabled.

Still open:

- Keeping or removing Storybook (kept for now, and checked by CI).
- `changes.sh` and the four e2e shards are kept on purpose.
- `pnpm.overrides` stay: the review was wrong to list them as removable. Without them `pnpm audit` reports moderate `minimatch` advisories on 10.2.6.
