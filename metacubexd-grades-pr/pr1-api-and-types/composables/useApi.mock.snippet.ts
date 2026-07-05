// packages/ui/composables/useApi.ts  — PR1 mock-mode patch
//
// Apply inside the existing `getMockData()` function in useApi.ts (around
// line 150, just before the `return {}` fallback at the end). The
// mock-mode routing table mirrors the production paths 1:1 so tests
// using `MOCK_MODE=true` exercise the same client code path.
//
// Mock data shape follows the live backend:
//   - 4 fake proxies (HK-01, US-01, JP-01, SG-01)
//   - 6 fake services (github / google / openai / youtube / twitter / apple)
//   - Grade is randomly sampled; latency jittered like `useApi.ts:43`
//
// The matrix page (PR3) is the primary consumer; PR1 only needs this
// to exist so `pnpm dev:mock` doesn't 404 on the new endpoints.

interface MockServiceSpec {
  id: string
  url: string
  domains: string[]
  /** Per-proxy base latency in ms; jitter ±30% applied at sample time. */
  base: Record<string, number>
}

const MOCK_SERVICES: MockServiceSpec[] = [
  {
    id: 'github',
    url: 'https://github.com',
    domains: ['.github.com', '.githubusercontent.com', '.githubassets.com'],
    base: { 'HK-01': 80, 'US-01': 180, 'JP-01': 120, 'SG-01': 90 },
  },
  {
    id: 'google',
    url: 'https://www.google.com/generate_204',
    domains: ['.google.com', '.youtube.com', '.googlevideo.com'],
    base: { 'HK-01': 60, 'US-01': 220, 'JP-01': 90, 'SG-01': 70 },
  },
  {
    id: 'openai',
    url: 'https://chat.openai.com',
    domains: ['.openai.com', '.chatgpt.com'],
    base: { 'HK-01': 250, 'US-01': 90, 'JP-01': 300, 'SG-01': 200 },
  },
  {
    id: 'youtube',
    url: 'https://www.youtube.com/oembed',
    domains: ['.youtube.com', '.ytimg.com'],
    base: { 'HK-01': 70, 'US-01': 200, 'JP-01': 110, 'SG-01': 85 },
  },
  {
    id: 'twitter',
    url: 'https://api.twitter.com/1.1/account/verify_credentials.json',
    domains: ['.twitter.com', '.x.com', '.twimg.com'],
    base: { 'HK-01': 400, 'US-01': 150, 'JP-01': 500, 'SG-01': 380 },
  },
  {
    id: 'apple',
    url: 'https://www.apple.com/library/safari/readiness-test',
    domains: ['.apple.com', '.icloud.com'],
    base: { 'HK-01': 50, 'US-01': 240, 'JP-01': 80, 'SG-01': 60 },
  },
]

const MOCK_PROXY_NAMES = ['HK-01', 'US-01', 'JP-01', 'SG-01']

function mockGradeFromSamples(samples: number, alive: number): {
  loss_pct: number
  median_ms: number
  p95_ms: number
  stdev_ms: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F' | '?'
} {
  if (samples === 0) {
    return {
      loss_pct: 0,
      median_ms: 0,
      p95_ms: 0,
      stdev_ms: 0,
      grade: '?',
    }
  }
  const loss = ((samples - alive) / samples) * 100
  if (alive === 0) {
    return { loss_pct: 100, median_ms: 0, p95_ms: 0, stdev_ms: 0, grade: 'F' }
  }
  const median = Math.round(50 + Math.random() * 200)
  const p95 = Math.round(median * (1.4 + Math.random() * 0.6))
  const stdev = Math.round(median * 0.15)
  let grade: 'A' | 'B' | 'C' | 'D' | 'F' | '?'
  if (loss >= 50) grade = 'F'
  else if (loss >= 20) grade = 'D'
  else if (loss < 5 && median < 200) grade = 'A'
  else if (loss < 10 && median < 350) grade = 'B'
  else grade = 'C'
  return { loss_pct: loss, median_ms: median, p95_ms: p95, stdev_ms: stdev, grade }
}

function mockSampleDelay(spec: MockServiceSpec, proxy: string): number {
  const base = spec.base[proxy] ?? 200
  const jitter = base * 0.3
  return Math.max(1, Math.round(base - jitter + Math.random() * jitter * 2))
}

function mockResultsForAll(): unknown[] {
  const out: unknown[] = []
  const now = new Date().toISOString()
  for (const spec of MOCK_SERVICES) {
    for (const proxy of MOCK_PROXY_NAMES) {
      const samples = 10 + Math.floor(Math.random() * 20)
      const alive = Math.floor(samples * (0.7 + Math.random() * 0.3))
      const stats = mockGradeFromSamples(samples, alive)
      out.push({
        service: spec.id,
        url: spec.url,
        samples,
        alive_samples: alive,
        ...stats,
        last_delay_ms: mockSampleDelay(spec, proxy),
        last_checked: now,
      })
    }
  }
  return out
}

function mockResultsForProxy(proxyName: string): unknown[] {
  const all = mockResultsForAll() as Array<{ service: string }>
  // Spread the per-proxy aggregate by sampling one (proxy, service) at a time:
  // the production API actually returns every service for one proxy, so we
  // need to differentiate the per-proxy view.
  const out: unknown[] = []
  const now = new Date().toISOString()
  for (const spec of MOCK_SERVICES) {
    const samples = 10 + Math.floor(Math.random() * 20)
    const alive = Math.floor(samples * (0.7 + Math.random() * 0.3))
    const stats = mockGradeFromSamples(samples, alive)
    out.push({
      service: spec.id,
      url: spec.url,
      samples,
      alive_samples: alive,
      ...stats,
      last_delay_ms: mockSampleDelay(spec, proxyName),
      last_checked: now,
    })
  }
  // touch all so the linter keeps the var (it's actually unused — kept for
  // future extensions that filter by service).
  void all
  return out
}

// ─── Insert into getMockData() ────────────────────────────────────────────
//
// Place these `if` blocks BEFORE the final `return {}` at the bottom of
// the existing getMockData() function. Order matters: `proxies/grades/...`
// paths must be checked before the generic `proxies/{name}` catch-all
// further up the function (mirrors how the latency endpoints are matched
// today — see the comment "must be matched before the generic `proxies/`
// catch-all" in useApi.ts).

export const GRADES_MOCK_PATCH = /* ts */ `
  // ── Grades: PR1 mock patch ────────────────────────────────────────
  if (path === 'grades/services') {
    return {
      services: ${JSON.stringify(
        MOCK_SERVICES.map((s) => ({ id: s.id, url: s.url, domains: s.domains })),
      )},
    }
  }
  if (path.startsWith('grades/proxies/') && path.endsWith('/retest')) {
    const id = 'mock-' + Math.random().toString(36).slice(2, 10)
    return { id, state: 'queued', started_at: new Date().toISOString() }
  }
  if (path === 'grades/proxies/retest') {
    const id = 'mock-' + Math.random().toString(36).slice(2, 10)
    return { id, state: 'queued', started_at: new Date().toISOString() }
  }
  if (path.startsWith('grades/group/') && path.endsWith('/retest')) {
    const id = 'mock-' + Math.random().toString(36).slice(2, 10)
    return { id, state: 'queued', started_at: new Date().toISOString() }
  }
  if (path.startsWith('grades/jobs/')) {
    return {
      id: path.slice('grades/jobs/'.length),
      state: 'done',
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
    }
  }
  if (path.startsWith('grades/proxies/') && !path.endsWith('/retest')) {
    const name = decodeURIComponent(path.slice('grades/proxies/'.length))
    return { name, grades: ${JSON.stringify([])}.concat(mockResultsForProxy(name)) }
  }
  if (path === 'grades/proxies') {
    return { grades: mockResultsForAll() }
  }
`

// Helper hook the existing getMockData() can call. Marked `_mockFn` so it
// doesn't clash with any future exported symbol in the file.
export function _gradeMockAll() {
  return mockResultsForAll()
}
export function _gradeMockProxy(name: string) {
  return mockResultsForProxy(name)
}