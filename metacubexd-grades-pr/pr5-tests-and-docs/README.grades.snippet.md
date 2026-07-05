<!--
  packages/ui/README.md  — PR5 incremental patch (append a section)
-->

## Grades Page

A new top-level page (`#grades`) shows every proxy's letter grade per
probed service. Requires a backend that exposes the `/grades/*` API
(currently Meta mihomo with the Grades PR). On older backends the page
shows a "Backend does not expose /grades" hint.

### Use

1. Configure a `smart-select` group with `builtin:` services in your mihomo
   config (see the mihomo PR4 release notes for the full schema).
2. Open `/#/grades`. The matrix renders automatically once the backend
   reports supported services.
3. Click column headers to sort; click any cell to open the node
   detail drawer; use the toolbar to retest single nodes or all.

### Mock mode

Run `pnpm dev:mock` to exercise the page without a real backend.
Four fake proxies (HK-01 / US-01 / JP-01 / SG-01) and six fake services
(github / google / openai / youtube / twitter / apple) are wired up.

### Architecture

- `types/grades.ts` — wire types
- `composables/useApi.ts` — `/grades/*` HTTP client
- `stores/grades.ts` — Pinia store, polling, throttled retest
- `composables/useGradesStream.ts` (PR4) — optional WebSocket subscriber
- `components/{GradeBadge,GradeMatrixCell,GradesMatrix,GradesDrawer,GradesView}.vue` — UI
- `pages/grades.vue` — route entry

### Testing

- `pnpm test:unit` — covers `useApi.grades.test.ts` and `stores/grades.test.ts`
- `pnpm test:e2e` — covers `e2e/grades.spec.ts` (Playwright)

### Limitations

- WebSocket push (PR4) requires a mihomo build that implements
  `/grades/ws`. The page degrades to polling if not available.
- The "Group" dropdown is wired up but currently shows only "All nodes";
  per-group filtering awaits the mihomo REST expansion.
- The CSV export button is a placeholder.