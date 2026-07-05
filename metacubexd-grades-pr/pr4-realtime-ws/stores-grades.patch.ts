// stores/grades.ts  — PR4 incremental patch
//
// Add these three actions inside the `useGradesStore = defineStore(...)`
// setup function, right after the existing `servicesForProxy` action.
// Each takes the existing `matrix` ref and patches it immutably so
// reactive consumers re-render.
//
// All three are O(1) or O(N) where N = number of services affected.
// They MUST replace the outer Map reference (`matrix.value = new Map(...)`)
// even if the inner Map mutates in place, otherwise Pinia's shallow
// reactivity won't trigger updates.

import type { ServiceProbeResult } from '~/types/grades'

// Inside useGradesStore:
//   applySingleUpdate(proxy: string, service: string, result: ServiceProbeResult)
//   applyBulkUpdate(results: ServiceProbeResult[])
//   applyCircuitEvent(proxy: string, evt: { tripped_until: string | null; fail_streak: number })

// ─── Code to add ──────────────────────────────────────────────────────────

function applySingleUpdate(
  proxy: string,
  service: string,
  result: ServiceProbeResult,
) {
  // Clone outer to trigger reactivity, even when the inner service
  // bucket already exists. We always replace the inner Map too — it's
  // cheap and keeps the diff explicit.
  const nextOuter = new Map(matrix.value)
  const oldInner = nextOuter.get(service)
  const nextInner = new Map(oldInner ?? new Map<string, ServiceProbeResult>())
  nextInner.set(proxy, result)
  nextOuter.set(service, nextInner)
  matrix.value = nextOuter
  lastLoadedAt.value = new Date()
}

function applyBulkUpdate(results: ServiceProbeResult[]) {
  // Pivot into (service, proxy) and apply in one shot. Equivalent to
  // re-running pivot() on a fresh payload.
  const next = new Map<string, Map<string, ServiceProbeResult>>()
  for (const r of results) {
    const proxyKey =
      (r as { proxy?: string }).proxy ?? r.service /* back-compat */
    let inner = next.get(r.service)
    if (!inner) {
      inner = new Map()
      next.set(r.service, inner)
    }
    inner.set(proxyKey, r)
  }
  matrix.value = next
  lastLoadedAt.value = new Date()
}

function applyCircuitEvent(
  proxy: string,
  evt: { tripped_until: string | null; fail_streak: number },
) {
  // Lightweight reactive map. Components that want to surface circuit
  // status (e.g. GradesDrawer banner) read this ref.
  const next = new Map(circuitState.value)
  next.set(proxy, {
    tripped_until: evt.tripped_until,
    fail_streak: evt.fail_streak,
  })
  circuitState.value = next
}

// ─── Companion state to add at the top of the setup ──────────────────────
//
// Inside useGradesStore, with the other refs:
//
//   const circuitState = ref<Map<string, {
//     tripped_until: string | null
//     fail_streak: number
//   }>>(new Map())
//
// And add `circuitState` to the returned object so components can read it.

// ─── Companion update to GradesDrawer.vue ────────────────────────────────
//
// Replace the existing `circuitTripped` computed with:
//
//   const circuitTripped = computed(() => {
//     const tripped = gradesStore.circuitState.get(props.proxy ?? '')
//     if (!tripped) return false
//     if (!tripped.tripped_until) return false
//     return new Date(tripped.tripped_until).getTime() > Date.now()
//   })
//
//   const failStreak = computed(() =>
//     gradesStore.circuitState.get(props.proxy ?? '')?.fail_streak ?? 0,
//   )
//
// And update the banner to show fail_streak:
//   {{ t('grades.drawer.circuit.streak', { n: failStreak }) }}