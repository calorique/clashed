# API 契约：mihomo `/grades/*` ↔ metacubexd 客户端

> 两个仓库的同步接口定义。
> **mihomo 侧实现**：见 `MIHOMO_AUTO_TEST_PLAN.md` §2.9（PR4）
> **metacubexd 侧消费**：见 `METACUBEXD_GRADES_PLAN.md`

## 1. Grade 枚举

```go
// mihomo constant/grade.go
type Grade int
const (
    GradeUnknown Grade = iota
    GradeF
    GradeD
    GradeC
    GradeB
    GradeA
)
```

JSON 序列化：用 `String()` 产单字符大写字母 `"A"|"B"|"C"|"D"|"F"|"?"`。
**客户端 TS**：

```ts
export type Grade = 'A' | 'B' | 'C' | 'D' | 'F' | '?'
```

## 2. ServiceProbeResult

```ts
interface ServiceProbeResult {
  service:        string     // 服务 id（小写无空格），e.g. "github"
  url:            string     // 测试 URL
  samples:        number     // 总采样（含失败）
  alive_samples:  number
  loss_pct:       number     // 0.0–100.0，浮点
  median_ms:      number     // 0 表示无成功样本
  p95_ms:         number
  stdev_ms:       number
  last_delay_ms:  number
  grade:          Grade
  last_checked:   string     // ISO8601 UTC, e.g. "2026-07-05T07:08:33Z"
}
```

边界情况（mihomo 侧处理，客户端只读）：

| 情况 | samples | alive_samples | median/p95/stdev/last_delay | grade |
|---|---|---|---|---|
| 完全没测过 | 0 | 0 | 0 | "?" |
| 测过但全失败 | ≥1 | 0 | 0 | "F" |
| 样本不足（<3） | 1–2 | 0–2 | 真实值或 0 | "?" |
| 正常 | ≥3 | ≥1 | 真实值 | "A"/"B"/"C"/"D"/"F" |

## 3. GradeService

```ts
interface GradeService {
  id:      string     // "github"
  domains: string[]   // [".github.com", ".githubusercontent.com", ".githubassets.com"]
  url:     string     // "https://github.com"
}
```

## 4. JobStatus

```ts
interface JobStatus {
  id:         string
  state:      'queued' | 'running' | 'done' | 'error'
  started_at: string     // ISO8601
  ended_at?:  string
  error?:     string
}
```

## 5. 路由表

| Method | Path | Request | Response | Status codes |
|---|---|---|---|---|
| GET | `/grades/services` | — | `{ services: GradeService[] }` | 200 |
| GET | `/grades/proxies?service=github` | — | `{ grades: ServiceProbeResult[] }` | 200 |
| GET | `/grades/proxies/{name}` | — | `{ name: string, grades: ServiceProbeResult[] }` | 200 / 404 |
| POST | `/grades/proxies/{name}/retest` | — | `{ id, state: 'queued' }` | 202 / 404 / 429 |
| POST | `/grades/proxies/retest` | — | `{ id, state: 'queued' }` | 202 / 429 |
| POST | `/grades/group/{name}/retest` | — | `{ id, state: 'queued' }` | 202 / 404 / 429 |
| GET | `/grades/jobs/{id}` | — | `JobStatus` | 200 / 404 |

### 5.1 节流响应

mihomo 侧节流触发时返回 `429 Too Many Requests`，body：

```json
{ "error": "throttled", "retry_after_ms": 30000 }
```

客户端收到 429 时 toast：`Retest throttled. Try again in {retry_after_ms/1000}s`，不重试。

## 6. 鉴权

所有 `/grades/*` 路由与现有 `/proxies/*` 一致：mihomo `secret` 配置生效时需 `Authorization: Bearer <secret>` header。客户端 `useApi.ts` 已统一处理，无需额外改动。

## 7. CORS

与现有 API 同源处理即可。如果 mihomo 在容器里跑（`metacubexd-server` 镜像），CORS 已由 server 注入 `CONTROL_TOKEN`，与现有路由行为一致。

## 8. 版本协商

mihomo v1.x 起新增路由。客户端如何知道后端是否支持？

- 探测：`GET /grades/services`
  - 200 → 支持
  - 404 → 不支持（页面降级为 "Backend does not expose /grades. Update to Meta mihomo v1.x+"）

不需要在 `/version` 解析版本号字符串。404 探测更鲁棒。

## 9. 字段一致性 checklist

后端开发对照表：

- [ ] `grade` 单字符大写（"A"|"B"|"C"|"D"|"F"|"?"），不用 `"GRADE_A"` 等枚举
- [ ] 所有时间字段 ISO8601 UTC（`time.Now().UTC().Format(time.RFC3339)`）
- [ ] `loss_pct` 是 `float64` JSON 序列化（不是整数百分比）
- [ ] `samples < 3` 时 `grade = "?"`
- [ ] `alive_samples == 0` 时所有 `*_ms = 0`，`loss_pct = 100`
- [ ] `domains` 数组无空字符串
- [ ] `url` 非空且 trim 过
- [ ] `service` id 与 `builtinDomainGroups` key 完全一致（小写、英文、无空格）

## 10. WebSocket 推送契约（PR4 备选）

> PR4 仅在 mihomo 实现后才生效；未实现时客户端走 polling fallback。

```
GET /grades/ws   (101 Switching Protocols)

Server → Client:
{
  "type": "grade.update",       // 单条更新
  "name": "HK-01",
  "service": "github",
  "result": { ...ServiceProbeResult }
}

{
  "type": "grade.bulk",         // 批量更新（定时推送 / 重测完成）
  "results": ServiceProbeResult[]
}

{
  "type": "circuit.tripped",    // 熔断事件
  "name": "US-01",
  "tripped_until": "2026-07-05T07:10:00Z",
  "fail_streak": 3
}

{
  "type": "ping"                // 心跳（30s 一次）
}

Client → Server:
{ "type": "pong" }
```

客户端 `useGradesStream.ts`：
- 收到 `grade.update` / `grade.bulk` → 局部 patch store（O(1) 替换）
- 收到 `circuit.tripped` → store.proxies[name].circuitTrippedUntil = ...
- 收到 `ping` → 30s 内必须回 `pong`，否则断线重连
- 连接断开 → 指数退避重连，最多 5 次 → fallback polling