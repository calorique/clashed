// packages/ui/composables/useApi.ts  — PR1 incremental patch
//
// Apply this after line 309 (after `proxyGroupLatencyTestAPI`).
// All functions follow the existing `xxxAPI()` convention in useApi.ts.
// Mock-mode interception (see PR1 README + API_CONTRACT.md §6) is added
// in a sibling snippet: `useApi.mock.snippet.ts` (kept separate so the
// diff against upstream is small).

import type {
  GradeProxiesResponse,
  GradeProxyResponse,
  GradeServicesResponse,
  JobEnqueueResponse,
  JobStatus,
  ServiceProbeResult,
} from '~/types/grades'

// ─── List available probe services (builtin + custom) ─────────────────────

export function fetchGradeServicesAPI() {
  const request = useRequest()
  return request.get('grades/services').json<GradeServicesResponse>()
}

// ─── Bulk grades view: every (proxy × service) the backend has probed ─────

export function fetchAllGradesAPI(opts: { service?: string } = {}) {
  const request = useRequest()

  // `service=` filters the server-side fan-out. Omitted → return every
  // (proxy, service) the backend has measured, in any order. The matrix
  // view in PR3 pivots by service × proxy on the client.
  const searchParams: Record<string, string> = {}
  if (opts.service) searchParams.service = opts.service

  return request
    .get('grades/proxies', { searchParams })
    .json<GradeProxiesResponse>()
}

// ─── Single-proxy grades: every service for one proxy ─────────────────────

export function fetchProxyGradesAPI(proxyName: string) {
  const request = useRequest()
  return request
    .get(`grades/proxies/${encodeURIComponent(proxyName)}`)
    .json<GradeProxyResponse>()
}

// ─── Async retest endpoints (return 202 + job id) ─────────────────────────
//
// All three share the same throttle semantics: backend returns 429 with
// `{ error: "throttled", retry_after_ms: N }` when called too soon. The
// client surfaces this via toast — no auto-retry, no exponential backoff
// (the throttle is the correct UX: tell the user when to come back).

interface RetestOpts {
  /** Used in the toast message — usually the proxy / group name. */
  label: string
}

async function postRetest(
  path: string,
  opts: RetestOpts,
): Promise<JobEnqueueResponse> {
  const request = useRequest()
  try {
    // Backend returns 202 with the job id; ky throws on 4xx/5xx by default
    // so we only reach `.json<JobEnqueueResponse>()` on 2xx.
    return await request
      .post(path, { timeout: 10_000 })
      .json<JobEnqueueResponse>()
  } catch (err: unknown) {
    // ky exposes the response via err.response; the body is the typed
    // throttle payload. We re-throw with a richer shape so callers
    // (stores/grades.ts) can branch on `err.isThrottle`.
    const status = (err as { response?: { status?: number } })?.response
      ?.status
    if (status === 429) {
      const throttle = {
        isThrottle: true as const,
        retry_after_ms: 30_000,
        label: opts.label,
      }
      throw throttle
    }
    throw err
  }
}

export function retestProxyGradesAPI(proxyName: string) {
  return postRetest(
    `grades/proxies/${encodeURIComponent(proxyName)}/retest`,
    { label: proxyName },
  )
}

export function retestAllGradesAPI() {
  // Throttle window is 5 min server-side; we mirror that on the client in
  // stores/grades.ts so a second click within 5 min short-circuits before
  // hitting the network.
  return postRetest('grades/proxies/retest', { label: 'all' })
}

export function retestGroupGradesAPI(groupName: string) {
  return postRetest(
    `grades/group/${encodeURIComponent(groupName)}/retest`,
    { label: groupName },
  )
}

// ─── Job polling ──────────────────────────────────────────────────────────

export function fetchJobStatusAPI(jobId: string) {
  const request = useRequest()
  return request.get(`grades/jobs/${encodeURIComponent(jobId)}`).json<JobStatus>()
}

// ─── Re-exports for ergonomic store consumption ───────────────────────────
//
// stores/grades.ts only needs the API surface; re-export the result type
// here so callers don't have to dual-import the type module.

export type { ServiceProbeResult }