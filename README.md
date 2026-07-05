# clashed

A monorepo that bundles our forks of Meta mihomo + metacubexd, plus the
design docs that drove them.

## Layout

```
clashed/
├── README.md                       # this file
├── MIHOMO_AUTO_TEST_PLAN.md        # mihomo side design (PR1–PR5 of /grades)
├── metacubexd-grades-pr/           # UI PR drafts (snippets ready to copy into the fork)
├── src/
│   ├── mihomo/      → github.com/calorique/mihomo       (submodule, branch: Meta)
│   └── metacubexd/  → github.com/calorique/metacubexd   (submodule, branch: main)
└── ...
```

## What's where

- **mihomo fork** — `calorique/mihomo` `Meta` branch. Adds the smart-select
  outbound group, A–F grade computation, REST `/grades/*` routes, circuit
  breaker, throttled retest jobs, and bbolt-backed grade persistence.
  See `MIHOMO_AUTO_TEST_PLAN.md` for the spec.

- **metacubexd fork** — `calorique/metacubexd` `main`. Adds the `/grades`
  matrix page: types, Pinia store, virtualised grid, sortable columns,
  right-side node drawer, WebSocket push (PR4), vitest coverage. See
  `metacubexd-grades-pr/METACUBEXD_GRADES_PLAN.md`.

- **metacubexd-grades-pr/** — the per-PR snippets and READMEs we used to
  land the changes. Kept here as the upstream-proposal record; the actual
  landed code lives in the metacubexd fork's git history.

## Submodule workflow

```bash
# fresh clone (after pushing this repo to GitHub)
git clone https://github.com/calorique/clashed.git
cd clashed
git submodule update --init --recursive

# update a submodule to its remote tip
cd src/mihomo && git pull origin Meta
cd ../..
git add src/mihomo
git commit -m "chore: bump mihomo fork"
git push
```

Both submodules track `branch = Meta` (mihomo) and `main` (metacubexd) by
default — see `.gitmodules`. To switch one to a different branch:

```bash
cd src/metacubexd && git checkout feat/some-branch
cd ../..
git add src/metacubexd
git commit -m "chore: pin metacubexd to feat branch"
```

## Why submodules and not subtrees?

The two forks have independent release cadences (mihomo's PR4 might take
weeks; metacubexd's PRs can land daily). Submodules give us:

1. **Independent versioning** — each fork has its own commit graph + tag
   history; we don't pollute either with cross-fork merge commits.
2. **Independent CI** — `src/mihomo/ci.yml` and `src/metacubexd/ci.yml`
   can run in their own contexts (we don't run them here; the upstream
   forks' CI handles that).
3. **Independent review** — opening a PR against `calorique/clashed`
   that touches `src/mihomo` shows the diff cleanly against the submodule
   pin, not against a tangled cross-project merge.

Trade-off: collaborators must remember to run `git submodule update` after
checkout. The `.gitmodules` ships with both URLs already configured.

## Local development

Each submodule has its own README and tooling. The two don't share
dependencies.

```bash
# mihomo (Go)
cd src/mihomo
go build ./...

# metacubexd (pnpm + Nuxt)
cd ../metacubexd
pnpm install
pnpm dev        # http://localhost:3000
pnpm dev:mock   # without a real backend
```

## Top-level orchestration

`make` (or `pnpm` scripts via the root `package.json`) fans out into
each submodule. Run `make help` for the full list.

| Command | Effect |
|---|---|
| `make init` | `git submodule update --init --recursive` |
| `make install` | `pnpm install` in metacubexd |
| `make build-mihomo` | compile mihomo to `./bin/mihomo` (45 MB Mach-O) |
| `make build-ui` | nuxt build the dashboard to `src/metacubexd/packages/ui/.output` |
| `make build` | both of the above |
| `make dev-ui` | start metacubexd dev server on `http://localhost:3000` |
| `make dev-ui-mock` | same, but with `MOCK_MODE=true` (no backend needed) |
| `make test-mihomo` | `go test` against the packages we own (skips `listener/inbound` flake) |
| `make test-ui` | vitest unit tests in metacubexd |
| `make test` | both of the above |
| `make typecheck` | `vue-tsc --noEmit` |
| `make lint` | `eslint --fix` on the UI |
| `make check` | full pre-merge gate (typecheck + lint + test) |
| `make clean` | remove `./bin/` and `.output/` |

Equivalent `npm run <x>` works because the root `package.json` mirrors
the same targets. Use whichever feels closer to your muscle memory.

## Status

- `calorique/metacubexd` `main` is 6 commits ahead of upstream
  MetaCubeX/metacubexd (the 5 PRs + 1 chore fix).
- `calorique/mihomo` `Meta` is 6 commits ahead of upstream
  MetaCubeX/mihomo (smart-select PR1–PR5 + 1 hardening follow-up).
- This `calorique/clashed` repo pins both forks at their current
  tips and tracks them going forward.

## Upstream coordination

We **do not** open PRs against MetaCubeX/* from this fork. The
PRs that landed in `calorique/metacubexd` were closed without
upstream review at our request — this fork is the canonical home.

If you ever decide to upstream changes:

```bash
# from the submodule worktree
cd src/metacubexd
gh repo fork MetaCubeX/metacubexd --remote upstream-fork --clone=false
git remote add upstream https://github.com/MetaCubeX/metacubexd.git
git push <upstream-fork-branch> <branch>
gh pr create --repo MetaCubeX/metacubexd ...
```

But for now: this fork is private-ish development, no upstream pressure.