# mihomo 自动测试 + 节点重新分级 修改方案

> 基于 `/Users/lambert/Workspace/clashed/mihomo`（branch `Meta`，本地 working tree 含未提交的 `smart-select` 改动）
>
> 目标：常用网站（github / google / youtube / chatgpt / telegram / netflix …）自动测试 + 节点按网站重新分级 + 对外暴露 REST API

---

## 0. 现状盘点（关键发现）

读完整相关源码后的事实摘要：

### 0.1 基础设施已经齐全

| 能力 | 位置 | 备注 |
|---|---|---|
| `Proxy.URLTest(ctx, url, expectedStatus)` 接受任意 URL | `adapter/adapter.go:166` | 走 HTTP HEAD |
| `Proxy.extra xsync.Map[string, *internalProxyState]` 每个 URL 独立延迟历史 | `adapter/adapter.go:38` | 已 key-by-URL |
| `AliveForTestUrl(url)` / `LastDelayForTestUrl(url)` / `ExtraDelayHistories()` | `adapter/adapter.go:46,118,93` | API 已就绪 |
| `HealthCheck` 多 URL 调度 | `adapter/provider/healthcheck.go:33` | `extra map[string]*extraOption` + `registerHealthCheckTask` |
| `RegisterHealthCheckTask(url, expectedStatus, filter, interval)` | `constant/provider/interface.go:85` | 公共 API |

### 0.2 已经存在但未文档化的 `smart-select` 组（working tree 中未提交）

| 文件 | 状态 |
|---|---|
| `constant/adapters.go` | 新增 `SmartSelect` enum |
| `adapter/outboundgroup/util.go` | 加入 `ProxyGroup` / `SelectAble` 接口实现 |
| `adapter/outboundgroup/smartselect.go` | **新文件 407 行**，核心实现 |
| `adapter/outboundgroup/parser.go` | 注册 `type: smart-select`、6 个内置 builtin |

**当前 builtin 服务**（仅 6 个）：

| id | domains | test_url |
|---|---|---|
| google | .google.com, .youtube.com, .blogger.com, .googlevideo.com, .gstatic.com, .googleapis.com | `https://www.google.com/generate_204` |
| github | .github.com, .githubusercontent.com, .githubassets.com | `https://github.com` |
| openai | .openai.com, .chatgpt.com, .anthropic.com | `https://chat.openai.com` |
| youtube | .youtube.com, .youtubego.com, .ytimg.com | `https://www.youtube.com/oembed` |
| twitter | .twitter.com, .x.com, .twimg.com | `https://api.twitter.com/1.1/account/verify_credentials.json` |
| apple | .apple.com, .icloud.com | `https://www.apple.com/library/safari/readiness-test` |

### 0.3 现有实现的已知 Bug（专家 Agent 已审查）

| # | Bug | 位置 | 影响 |
|---|---|---|---|
| **B1** | `ss.fastNode` 跨 URL 共享，`selectProxy` 与 `fast` 都写入 | `smartselect.go:51, 214, 263` | 并发为不同域选节点时，最后一个 callback 覆盖 `fastNode`，后续判断错位 |
| **B2** | 后缀匹配 `.google.com` 对 `google.com`（无前缀点）**不匹配** | `smartselect.go:149-151` | `google.com` 不会匹配内置 `.google.com` 规则，需补 exact-match 回退 |
| **B3** | `NewSmartSelect` 把 `expectedStatus` 传成 `nil` | `smartselect.go:403` | 任何 2xx 都接受，对 404 静态页敏感的服务不严 |
| **B4** | `HealthCheck.url == 0` 时 healthcheck 自动 disabled | `healthcheck.go:79-81` 与 `process():49-60` | 用户若没设 `interval`，**所有 builtin 健康检查都不跑** |
| **B5** | builtin URL == provider 主 URL 时被 `registerHealthCheckTask` 静默丢弃 | `healthcheck.go:70` | `log.Debugln("ignore invalid health check url")` 误导，重复 URL 时 builtin 实际未注册 |
| **B6** | `URLTest` 失败同时把 `p.alive`（主历史）标 false | `adapter/adapter.go:176,194` | github 测一次失败 → 任何 `url-test` 组都认为该节点死了。向后兼容风险 |
| **B7** | `URLTest` 用 HTTP HEAD，部分服务（YouTube、Netflix）返回 405 | `adapter.go:218` | 真实环境下 builtin URL 可能一直失败 |
| **B8** | `ss.fastCache sync.Map` 无上限 | `smartselect.go:49` | 长期运行无界增长（实际量级很小，可接受） |
| **B9** | `HealthCheck.check()` 用 `errgroup.SetLimit(10)`，K 服务 × N 节点 同时探 | `healthcheck.go:132` | 50 节点 × 24 builtin = 1200 并发探测，可能打爆 provider |

---

## 1. 总目标与范围

### 1.1 功能目标（用户视角）

1. **配置即用**：声明 `type: smart-select` + `builtin: [github, google, openai, youtube, …]` 后，mihomo 自动对每个内置服务做 HTTP 探活，按目标域名挑选当前对该服务延迟最低且存活的节点。
2. **节点按网站分级**：每个节点对每个服务都有一个稳定可查询的 Grade（A/B/C/D/F），由延迟中位数、丢包率、P95 综合得出。dashboard 可一次性拉全表。
3. **故障即时降级**：拨号失败时即时触发对该 (proxy, host) 的重测，避免下一个连接继续走坏节点。
4. **路由规则自动生成**：在 `builtin` 里声明 `github` 后，dashboard 可拉取应自动追加的 `DOMAIN-SUFFIX,…` 规则，省去手写。
5. **持久化**：分级和"按服务粘性选择"可跨重启保留。

### 1.2 非目标

- 不改 `url-test` / `fallback` / `load-balance` 的核心选择逻辑（避免回归）
- 不做 dashboard UI（dashboard 是独立仓库 `metacubexd` / `zashboard`）；只提供 API + JSON
- 不引入新协议

---

## 2. 修改方案（按文件）

### 2.1 `constant/adapters.go` — 公共类型扩展

新增 `Grade` 类型与 `ProxyGrade` 接口：

```go
// 放在 adapters.go 末尾或新文件 constant/grade.go

type Grade int

const (
    GradeUnknown Grade = iota
    GradeF
    GradeD
    GradeC
    GradeB
    GradeA
)

func (g Grade) String() string {
    switch g {
    case GradeA: return "A"
    case GradeB: return "B"
    case GradeC: return "C"
    case GradeD: return "D"
    case GradeF: return "F"
    default:     return "?"
    }
}

// ServiceProbeResult is the per-(service, proxy) aggregate exposed via API.
type ServiceProbeResult struct {
    Service      string  `json:"service"`         // e.g. "github"
    URL          string  `json:"url"`             // the test URL
    Samples      int     `json:"samples"`
    AliveSamples int     `json:"alive_samples"`
    LossPct      float64 `json:"loss_pct"`
    MedianMs     uint16  `json:"median_ms"`
    P95Ms        uint16  `json:"p95_ms"`
    StdevMs      uint16  `json:"stdev_ms"`
    LastDelay    uint16  `json:"last_delay_ms"`
    Grade        Grade   `json:"grade"`
    LastChecked  time.Time `json:"last_checked"`
}

type Proxy interface {
    ProxyAdapter
    Adapter() ProxyAdapter
    AliveForTestUrl(url string) bool
    DelayHistory() []DelayHistory
    ExtraDelayHistories() map[string]ProxyState
    LastDelayForTestUrl(url string) uint16
    URLTest(ctx context.Context, url string, expectedStatus utils.IntRanges[uint16]) (uint16, error)

    // 新增：
    GradeForTestUrl(url string) Grade
    AllGrades() map[string]Grade
}
```

### 2.2 `adapter/adapter.go` — Grade 计算 + B6 修复

```go
// 新增：放在 adapter.go 末尾

// computeGrade derives A/B/C/D/F from a delay history.
//   samples<3       -> Unknown
//   loss>=50%       -> F
//   loss>=20%       -> D
//   median<300 & p95<800 & loss<5%   -> A
//   median<800 & loss<10%             -> B
//   else                              -> C
func gradeFromHistory(h []C.DelayHistory) (C.Grade, int, int, uint16, uint16) {
    if len(h) == 0 {
        return C.GradeUnknown, 0, 0, 0, 0
    }
    alive := 0
    var samples []uint16
    for _, e := range h {
        if e.Delay > 0 {
            alive++
            samples = append(samples, e.Delay)
        }
    }
    loss := 100 - alive*100/len(h)
    if len(samples) == 0 {
        return C.GradeF, 0, 100, 0, 0
    }
    sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
    median := samples[len(samples)/2]
    p95 := samples[len(samples)*95/100]
    if p95 >= len(samples) { p95 = samples[len(samples)-1] }

    var g C.Grade
    switch {
    case loss >= 50:
        g = C.GradeF
    case loss >= 20:
        g = C.GradeD
    case loss < 5 && median < 300 && p95 < 800:
        g = C.GradeA
    case loss < 10 && median < 800:
        g = C.GradeB
    default:
        g = C.GradeC
    }
    return g, alive, loss, median, p95
}

func (p *Proxy) GradeForTestUrl(url string) C.Grade {
    g, _, _, _, _ := gradeFromHistory(p.DelayHistoryForTestUrl(url))
    return g
}

func (p *Proxy) AllGrades() map[string]C.Grade {
    out := map[string]C.Grade{}
    p.extra.Range(func(k string, st *internalProxyState) bool {
        g, _, _, _, _ := gradeFromHistory(st.history.Copy())
        out[k] = g
        return true
    })
    return out
}
```

**修 B6** — `URLTest` 中的 `p.alive.Store(alive)` 仅在 `url == ""` 或 `url == hc.url` 时执行（避免单次失败污染主历史）。改动位于 `URLTest` 第 169-200 行：

```go
defer func() {
    satisfied := resp != nil && (expectedStatus == nil || expectedStatus.Check(uint16(resp.StatusCode)))
    alive := err == nil && satisfied

    // 仅当这是"主 URL"测试时才动主历史；否则只动 extra map
    if url == "" || url == primaryURL {
        p.alive.Store(alive)
        record := C.DelayHistory{Time: time.Now()}
        if alive { record.Delay = t }
        p.history.Put(record)
        if p.history.Len() > defaultHistoriesNum { p.history.Pop() }
    }

    state, _ := p.extra.LoadOrStoreFn(url, /* … */)
    state.alive.Store(alive)
    record := C.DelayHistory{Time: time.Now()}
    if alive { record.Delay = t }
    state.history.Put(record)
    if state.history.Len() > defaultHistoriesNum { state.history.Pop() }
}()
```

`primaryURL` 通过 `NewProxy` 时由 caller 传入：保持向后兼容的默认值是 `DefaultTestURL`（即 `https://www.gstatic.com/generate_204`）。

### 2.3 `adapter/adapter.go` — 修 B7（HEAD 不友好 fallback）

```go
req, err := http.NewRequest(http.MethodHead, url, nil)
// … dial …
resp, err := client.Do(req)

// 修 B7：HEAD 被拒（405）时降级到 GET
if resp != nil && (resp.StatusCode == http.StatusMethodNotAllowed || resp.StatusCode == http.StatusBadRequest) {
    _ = resp.Body.Close()
    req, _ = http.NewRequest(http.MethodGet, url, nil)
    req = req.WithContext(ctx)
    resp, err = client.Do(req)
}
```

### 2.4 `adapter/outboundgroup/smartselect.go` — 修 B1 / B2 / on-demand retest

**修 B1（fastNode 跨 URL）**：把 `fastNode` 改成 `fastNodes map[string]C.Proxy`，key 为 `testUrl`。

```go
type SmartSelect struct {
    *GroupBase
    selected       string
    testUrl        string
    expectedStatus string
    tolerance      uint16
    disableUDP     bool

    domainRules []*domainRule
    defaultRule *domainRule

    fastCache  sync.Map                 // testUrl → *singledo.Single[C.Proxy]
    fastSingle *singledo.Single[C.Proxy]
    fastNodes  sync.Map                 // testUrl → C.Proxy  (per-URL preference)
}

func (ss *SmartSelect) resolveTestURL(host string) (string, bool) { /* 不变 */ }

func (ss *SmartSelect) selectProxy(metadata *C.Metadata, touch bool) C.Proxy {
    host := metadata.Host
    if host == "" { host = metadata.SniffHost }
    testUrl, _ := ss.resolveTestURL(host)

    single, _ := ss.fastCache.LoadOrStore(testUrl, singledo.NewSingle[C.Proxy](time.Second*10))
    sd := single.(*singledo.Single[C.Proxy])

    elm, _, shared := sd.Do(func() (C.Proxy, error) {
        proxies := ss.GetProxies(touch)
        if len(proxies) == 0 { return ss.emptyFallback, nil }
        if ss.selected != "" {
            for _, proxy := range proxies {
                if proxy.Name() == ss.selected { return proxy, nil }
            }
        }

        fast := proxies[0]
        minDelay := fast.LastDelayForTestUrl(testUrl)
        fastNotExist := true

        var prevNode C.Proxy
        if v, ok := ss.fastNodes.Load(testUrl); ok { prevNode = v.(C.Proxy) }

        for _, proxy := range proxies[1:] {
            if prevNode != nil && proxy.Name() == prevNode.Name() {
                fastNotExist = false
            }
            if !proxy.AliveForTestUrl(testUrl) { continue }
            d := proxy.LastDelayForTestUrl(testUrl)
            if d < minDelay { fast = proxy; minDelay = d }
        }

        if prevNode == nil || fastNotExist ||
            !prevNode.AliveForTestUrl(testUrl) ||
            prevNode.LastDelayForTestUrl(testUrl) > fast.LastDelayForTestUrl(testUrl)+ss.tolerance {
            ss.fastNodes.Store(testUrl, fast)
            prevNode = fast
        }
        return prevNode, nil
    })
    if shared && touch { ss.Touch() }
    return elm
}
```

**修 B2（exact-match 回退）**：

```go
case matchSuffix:
    if strings.EqualFold(host, strings.TrimPrefix(rule.pattern, ".")) {
        return rule.url, true  // exact host without leading dot
    }
    if strings.HasSuffix(host, rule.pattern) {
        return rule.url, true
    }
```

**on-demand retest（D 节）**：在 `DialContext` 失败时即时探一次。

```go
func (ss *SmartSelect) DialContext(ctx context.Context, metadata *C.Metadata) (c C.Conn, err error) {
    proxy := ss.selectProxy(metadata, true)
    c, err = proxy.DialContext(ctx, metadata)
    if err == nil {
        c.AppendToChains(ss)
    } else {
        ss.onDialFailed(proxy.Type(), err, ss.healthCheck)
        // 新增：立即对该 URL 重测本节点
        go ss.retestSingle(proxy, metadata)
    }
    /* … handshake callback 同原逻辑 … */
    return c, err
}

func (ss *SmartSelect) retestSingle(p C.Proxy, metadata *C.Metadata) {
    testUrl, _ := ss.resolveTestURL(metadata.Host)
    if testUrl == "" { return }
    ctx, cancel := context.WithTimeout(context.Background(),
        time.Duration(ss.testTimeout)*time.Millisecond)
    defer cancel()
    expectedStatus, _ := utils.NewUnsignedRanges[uint16](ss.expectedStatus)
    _, _ = p.URLTest(ctx, testUrl, expectedStatus)
    // 失效该 URL 的 singledo 缓存
    if v, ok := ss.fastCache.Load(testUrl); ok {
        v.(*singledo.Single[C.Proxy]).Reset()
    }
}
```

### 2.5 `adapter/outboundgroup/parser.go` — 扩展 builtin + 修 B3/B5

**Builtin 扩展到 24 项**（新增 18 项，复用现有 6 项并对齐修复 `openai` 与 `anthropic` 拆分）：

```go
var builtinDomainGroups = map[string]struct {
    domains []string
    url     string
    headers map[string]string // 可选；如 netflix 加 UA
}{
    "google":   {[]string{".google.com", ".youtube.com", ".blogger.com", ".googlevideo.com", ".gstatic.com", ".googleapis.com"}, "https://www.google.com/generate_204", nil},
    "github":   {[]string{".github.com", ".githubusercontent.com", ".githubassets.com"}, "https://github.com", nil},
    "openai":   {[]string{".openai.com", ".chatgpt.com"}, "https://chat.openai.com", nil},
    "anthropic": {[]string{".anthropic.com", ".claude.ai"}, "https://claude.ai", nil},
    "youtube":  {[]string{".youtube.com", ".youtubego.com", ".ytimg.com"}, "https://www.youtube.com/oembed", nil},
    "twitter":  {[]string{".twitter.com", ".x.com", ".twimg.com"}, "https://api.twitter.com/1.1/account/verify_credentials.json", nil},
    "apple":    {[]string{".apple.com", ".icloud.com"}, "https://www.apple.com/library/safari/readiness-test", nil},
    "telegram": {[]string{".t.me", ".telegram.org", ".telegra.ph", ".telegram-cdn.org", ".telegram.me"}, "https://t.me/telegram", nil},
    "netflix":  {[]string{".netflix.com", ".nflxvideo.net", ".nflxso.net", ".nflxext.com"}, "https://www.netflix.com", map[string]string{"User-Agent": "Mozilla/5.0"}},
    "disneyplus": {[]string{".disneyplus.com", ".disney-plus.net", ".dssott.com"}, "https://www.disneyplus.com", map[string]string{"User-Agent": "Mozilla/5.0"}},
    "spotify":  {[]string{".spotify.com", ".spotifycdn.com"}, "https://www.spotify.com", nil},
    "bilibili": {[]string{".bilibili.com", ".bilibili.tv", ".hdslb.com", ".biliapi.net", ".bilivideo.com", ".b23.tv"}, "https://www.bilibili.com", nil},
    "reddit":   {[]string{".reddit.com", ".redd.it", ".redditmedia.com", ".redditstatic.com"}, "https://www.reddit.com", nil},
    "wikipedia":{[]string{".wikipedia.org", ".wikimedia.org", ".wikidata.org"}, "https://en.wikipedia.org/wiki/Main_Page", nil},
    "gitlab":   {[]string{".gitlab.com", ".gitlab-static.net"}, "https://gitlab.com", nil},
    "stackoverflow":{[]string{".stackoverflow.com",".stackexchange.com",".stackauth.com",".stackimg.com"}, "https://stackoverflow.com", nil},
    "steam":    {[]string{".steamcommunity.com", ".steampowered.com", ".steamcontent.com"}, "https://store.steampowered.com", nil},
    "twitch":   {[]string{".twitch.tv", ".twitchcdn.net"}, "https://www.twitch.tv", nil},
    "instagram":{[]string{".instagram.com", ".cdninstagram.com"}, "https://www.instagram.com", nil},
    "tiktok":   {[]string{".tiktok.com", ".tiktokv.com", ".musical.ly", ".tiktokcdn.com"}, "https://www.tiktok.com", nil},
    "duckduckgo":{[]string{".duckduckgo.com"}, "https://duckduckgo.com", nil},
    "gemini":   {[]string{".gemini.google.com"}, "https://gemini.google.com", nil},
    "perplexity":{[]string{".perplexity.ai"}, "https://www.perplexity.ai", nil},
    "grok":     {[]string{".x.ai", ".grok.com"}, "https://grok.com", nil},
}
```

**修 B3**：把 `expectedStatus` 真正传进 `RegisterHealthCheckTask`：

```go
for _, rule := range ss.domainRules {
    expectedStatus, _ := utils.NewUnsignedRanges[uint16](ss.expectedStatus)
    interval := uint(option.Interval)
    if interval == 0 { interval = 300 }   // 修 B4
    ss.providers[0].RegisterHealthCheckTask(rule.url, expectedStatus, "", interval)
    ss.providers[0].RegisterHealthCheckTask(rule.url, nil, "", uint(option.Interval))
    // header support via new method on HealthCheck (see 2.6)
}
```

**修 B5**：在 `registerHealthCheckTask` 中改成"重复 URL 替换 expectedStatus 而非丢弃"，或在外层 parser 用 `set`-like 结构去重。

### 2.6 `adapter/provider/healthcheck.go` — 多 URL 调度加固

1. **修 B4**：若 `hc.interval == 0`，第一次注册时强制设默认 300s：

```go
if hc.interval == 0 {
    hc.interval = time.Duration(interval) * time.Second
    if hc.interval == 0 {
        hc.interval = 300 * time.Second
    }
}
```

2. **修 B9**：把 `SetLimit(10)` 改成按规则 URL 数缩放 `max(2, 50/len(urls))`，并在 provider 层加全局 token-bucket。

3. **新增 headers 支持**：

```go
type extraOption struct {
    expectedStatus utils.IntRanges[uint16]
    filters        map[string]struct{}
    headers        map[string]string // 新增
}

func (hc *HealthCheck) RegisterHealthCheckTaskWithHeaders(url string, expectedStatus utils.IntRanges[uint16], filter string, headers map[string]string, interval uint) {
    hc.mu.Lock(); defer hc.mu.Unlock()
    if _, ok := hc.extra[url]; ok {
        // 合并 headers
        if headers != nil {
            if hc.extra[url].headers == nil { hc.extra[url].headers = map[string]string{} }
            for k,v := range headers { hc.extra[url].headers[k] = v }
        }
        return
    }
    hc.extra[url] = &extraOption{filters: map[string]struct{}{}, expectedStatus: expectedStatus, headers: headers}
}
```

在 `execute()` 中把 headers 加到 `http.NewRequest`（如果需要可重构 — 当前 `URLTest` 不接受 headers，所以建议在 parser 层走特殊 URL 而不是真传 headers）。

### 2.7 `adapter/outboundgroup/smartselect.go` — `AutoRules` 方法

```go
// AutoRules returns the DOMAIN-SUFFIX rule lines that should route these builtin
// domains to this group. Dashboards consume this from /rules/auto-from-groups.
func (ss *SmartSelect) AutoRules() []string {
    seen := map[string]struct{}{}
    var out []string
    for _, name := range ss.builtinNames {
        if bg, ok := builtinDomainGroups[name]; ok {
            for _, d := range bg.domains {
                if _, ok := seen[d]; ok { continue }
                seen[d] = struct{}{}
                out = append(out, fmt.Sprintf("DOMAIN-SUFFIX,%s,%s", strings.TrimPrefix(d, "."), ss.Name()))
            }
        }
    }
    return out
}
```

`builtinNames` 字段在 `NewSmartSelect` 中保存原始配置（之前没保存）。

### 2.8 `config/config.go` — 自动注入规则（可选）

新增字段 `cfg.AutoRules map[string][]string`，在 `parseProxies` 解析完所有 group 后由 `parser.go` 收集，在 `parseRules` 之前合并到 `cfg.Rules`。默认开启，提供 `experimental.auto-rules-from-smart-select: true/false` 开关（默认 true）。

具体位置：在 `parseProxies`（`config.go:940`）调用 `outboundgroup.ParseProxyGroup` 之后，新增：

```go
for name, g := range proxies {
    if ss, ok := g.Adapter().(*outboundgroup.SmartSelect); ok {
        cfg.AutoRules[name] = ss.AutoRules()
    }
}
// 现有：parseRules(cfg.Rules, ...)
// 改为：
allRules := append([]string{}, cfg.AutoRules flattened ... , cfg.Rules...)
```

### 2.9 `hub/route/grades.go` — 新文件，REST 端点

```go
package route

import (
    "context"
    "net/http"
    "strconv"
    "sync"
    "time"

    "github.com/metacubex/mihomo/adapter/outboundgroup"
    "github.com/metacubex/mihomo/component/profile/cachefile"
    C "github.com/metacubex/mihomo/constant"
    "github.com/metacubex/mihomo/tunnel"

    "github.com/metacubex/chi"
    "github.com/metacubex/chi/render"
    "golang.org/x/sync/singleflight"
)

var (
    gradeGroup singleflight.Group
    jobMu      sync.Mutex
    jobs       = map[string]*jobStatus{}
)

type jobStatus struct {
    ID        string    `json:"id"`
    State     string    `json:"state"` // queued|running|done|error
    StartedAt time.Time `json:"started_at"`
    EndedAt   time.Time `json:"ended_at,omitempty"`
    Error     string    `json:"error,omitempty"`
}

func gradeRouter() http.Handler {
    r := chi.NewRouter()
    r.Get("/services", getServices)
    r.Get("/proxies", getAllGrades)
    r.Route("/proxies/{name}", func(r chi.Router) {
        r.Use(parseProxyName)
        r.Get("/grades", getProxyGrades)
        r.Post("/retest", postProxyRetest)
    })
    r.Post("/proxies/retest", postAllRetest)
    r.Route("/group/{name}", func(r chi.Router) {
        r.Use(parseProxyName)
        r.Post("/retest", postGroupRetest)
    })
    r.Get("/jobs/{id}", getJob)
    return r
}

func getServices(w http.ResponseWriter, r *http.Request) {
    type svc struct {
        ID      string   `json:"id"`
        Domains []string `json:"domains"`
        URL     string   `json:"url"`
    }
    var out []svc
    for id, bg := range outboundgroup.BuiltinDomainGroups() { // expose getter
        out = append(out, svc{ID: id, Domains: append([]string{}, bg.Domains...), URL: bg.URL})
    }
    render.JSON(w, r, render.M{"services": out})
}

func getAllGrades(w http.ResponseWriter, r *http.Request) {
    svc := r.URL.Query().Get("service")
    var rows []C.ServiceProbeResult
    for _, p := range tunnel.Proxies() {
        for url, st := range p.ExtraDelayHistories() {
            if svc != "" && !serviceContainsURL(svc, url) { continue }
            rows = append(rows, aggregateGrade(p, url, st))
        }
    }
    render.JSON(w, r, render.M{"grades": rows})
}

func getProxyGrades(w http.ResponseWriter, r *http.Request) {
    name := r.Context().Value(CtxKeyProxyName).(string)
    p, ok := proxiesWithProviders()[name]
    if !ok { render.Status(r, http.StatusNotFound); render.JSON(w,r,ErrNotFound); return }
    var rows []C.ServiceProbeResult
    for url, st := range p.ExtraDelayHistories() {
        rows = append(rows, aggregateGrade(p, url, st))
    }
    render.JSON(w, r, render.M{"name": name, "grades": rows})
}

func aggregateGrade(p C.Proxy, url string, st C.ProxyState) C.ServiceProbeResult { /* see 2.10 */ }

func postProxyRetest(w http.ResponseWriter, r *http.Request) {
    name := r.Context().Value(CtxKeyProxyName).(string)
    id, j := startJob(func() error {
        p := proxiesWithProviders()[name]
        for u := range p.ExtraDelayHistories() {
            ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
            _, _ = p.URLTest(ctx, u, nil)
            cancel()
        }
        return nil
    })
    cachefile.Cache().SetJobStatus(id, j)  // optional persistence
    render.Status(r, http.StatusAccepted)
    render.JSON(w, r, render.M{"id": id, "state": "queued"})
}

func startJob(fn func() error) (string, *jobStatus) {
    id := utils.NewUUIDV4().String()
    j := &jobStatus{ID: id, State: "queued", StartedAt: time.Now()}
    jobMu.Lock(); jobs[id] = j; jobMu.Unlock()
    go func() {
        jobMu.Lock(); j.State = "running"; jobMu.Unlock()
        err := fn()
        jobMu.Lock()
        j.EndedAt = time.Now()
        if err != nil { j.State = "error"; j.Error = err.Error() } else { j.State = "done" }
        jobMu.Unlock()
    }()
    return id, j
}

func getJob(w http.ResponseWriter, r *http.Request) { /* … */ }
```

### 2.10 `hub/route/server.go` — 挂载

```go
r.Mount("/grades", gradeRouter())  // 加在 server.go:128 附近
```

### 2.11 `component/profile/cachefile/cache.go` — v2 schema

```go
bucketGrades        = []byte("grades")           // key=proxyName|url, value=JSON{Grade, LastChecked}
bucketServicePicked = []byte("servicepicked")     // key=serviceId, value=proxyName

func (c *CacheFile) SetGrade(proxy, url string, g C.Grade) { /* … bbolt write … */ }
func (c *CacheFile) GetGrades() map[string]map[string]C.Grade { /* … */ }

func (c *CacheFile) SetServicePicked(service, proxy string) { /* … */ }
func (c *CacheFile) GetServicePicked() map[string]string { /* … */ }
```

迁移：bbolt 自动兼容（新增 bucket 即写新数据），旧 cache.db 直接打开。

---

## 3. REST API 完整清单

| Method | Path | 用途 | 鉴权 | 频率 |
|---|---|---|---|---|
| GET | `/services` | 列 builtin | Bearer | 任意 |
| GET | `/proxies/grades?service=github` | 全节点对某服务分级 | Bearer | dashboard 轮询 |
| GET | `/proxies/{name}/grades` | 单节点全部分级 | Bearer | dashboard |
| POST | `/proxies/{name}/retest` | 立即重测 | Bearer | 节流 1/30s |
| POST | `/proxies/retest` | 全节点重测 | Bearer | 节流 1/5min |
| POST | `/group/{name}/retest` | 组重测 | Bearer | 节流 1/min |
| GET | `/jobs/{id}` | 查 job 状态 | Bearer | 轮询 |
| GET | `/rules/auto-from-groups` | 取应自动注入的路由规则 | Bearer | 任意 |

### 3.1 响应示例：`GET /proxies/HK-01/grades`

```json
{
  "name": "HK-01",
  "grades": [
    { "service": "github",   "url": "https://github.com",             "samples": 30, "alive_samples": 28, "loss_pct": 6.7,  "median_ms": 142, "p95_ms": 380, "stdev_ms": 64, "last_delay_ms": 138, "grade": "A", "last_checked": "2026-07-05T07:08:33Z" },
    { "service": "openai",   "url": "https://chat.openai.com",        "samples": 12, "alive_samples": 0,  "loss_pct": 100,  "median_ms": 0,   "p95_ms": 0,    "stdev_ms": 0,  "last_delay_ms": 0,   "grade": "F", "last_checked": "2026-07-05T07:08:30Z" },
    { "service": "youtube",  "url": "https://www.youtube.com/oembed", "samples": 25, "alive_samples": 24, "loss_pct": 4.0,  "median_ms": 210, "p95_ms": 540, "stdev_ms": 88, "last_delay_ms": 188, "grade": "B", "last_checked": "2026-07-05T07:08:31Z" }
  ]
}
```

### 3.2 Job 节流

在 `gradeRouter` 上加 middleware：同一 `(route, name)` 在 N 秒内只放行一次：

```go
var retestThrottle = newTokenBucket(map[string]time.Duration{
    "POST /proxies/{name}/retest": 30 * time.Second,
    "POST /proxies/retest":        5 * time.Minute,
    "POST /group/{name}/retest":   1 * time.Minute,
})
```

---

## 4. 配置 UX（最终 yaml 形态）

```yaml
proxy-groups:
  - name: Auto-Global
    type: smart-select
    proxies:
      - HK-01
      - US-01
      - JP-01
      - SG-01
    url: https://www.gstatic.com/generate_204   # 默认兜底 URL
    interval: 300
    timeout: 5000
    tolerance: 100
    expected-status: "200-399"
    lazy: true
    builtin:                  # 内置服务快捷方式（可选 + 自定义 rules）
      - google
      - github
      - openai
      - anthropic
      - youtube
      - twitter
      - telegram
      - netflix
      - spotify
      - bilibili
      - reddit
      - wikipedia
      - gitlab
      - stackoverflow
      - steam
      - twitch
      - duckduckgo
      - gemini
      - perplexity
      - grok
    rules:                    # 自定义扩展
      - pattern: ".sentry.io"
        url: "https://sentry.io/api/0/"
        type: suffix

  - name: Final-Selector
    type: select
    proxies:
      - Auto-Global
      - DIRECT
      - REJECT

# 可选：启用自动注入（默认 true）
experimental:
  auto-rules-from-smart-select: true
```

`docs/config.yaml` 第 1410 行附近增加 `smart-select` 章节，**翻译**现有中文注释并补充新字段说明。

---

## 5. 测试计划

`adapter/outboundgroup/` 当前**无任何测试文件**，需新建：

### 5.1 `adapter/outboundgroup/smartselect_test.go`

```go
package outboundgroup

import (
    "context"
    "testing"
    "time"

    "github.com/metacubex/mihomo/adapter"
    "github.com/metacubex/mihomo/common/queue"
    "github.com/metacubex/mihomo/common/utils"
    C "github.com/metacubex/mihomo/constant"
)

type fakeProxy struct { name string }
func (p *fakeProxy) Name() string { return p.name }
func (p *fakeProxy) Type() C.AdapterType { return C.Shadowsocks }
func (p *fakeProxy) Addr() string { return "" }
func (p *fakeProxy) SupportUDP() bool { return false }
func (p *fakeProxy) ProxyInfo() C.ProxyInfo { return C.ProxyInfo{} }
func (p *fakeProxy) MarshalJSON() ([]byte, error) { return nil, nil }
func (p *fakeProxy) DialContext(ctx context.Context, m *C.Metadata) (C.Conn, error) { return nil, nil }
func (p *fakeProxy) ListenPacketContext(ctx context.Context, m *C.Metadata) (C.PacketConn, error) { return nil, nil }
func (p *fakeProxy) SupportUOT() bool { return false }
func (p *fakeProxy) IsL3Protocol(m *C.Metadata) bool { return false }
func (p *fakeProxy) Unwrap(m *C.Metadata, touch bool) C.Proxy { return p }
func (p *fakeProxy) Close() error { return nil }
func (p *fakeProxy) Adapter() C.ProxyAdapter { return p }
func (p *fakeProxy) AliveForTestUrl(url string) bool { return true }
func (p *fakeProxy) DelayHistory() []C.DelayHistory { return nil }
func (p *fakeProxy) DelayHistoryForTestUrl(url string) []C.DelayHistory { return nil }
func (p *fakeProxy) ExtraDelayHistories() map[string]C.ProxyState { return nil }
func (p *fakeProxy) LastDelayForTestUrl(url string) uint16 { return 100 }
func (p *fakeProxy) URLTest(ctx context.Context, url string, e utils.IntRanges[uint16]) (uint16, error) { return 100, nil }

func TestResolveTestURL(t *testing.T) {
    rules := []*domainRule{
        {pattern: ".google.com", url: "u1", matchType: matchSuffix},
        {pattern: ".github.com", url: "u2", matchType: matchSuffix},
        {pattern: "exact.example", url: "u3", matchType: matchFull},
    }
    ss := &SmartSelect{domainRules: rules}
    cases := []struct{ host, want string }{
        {"www.google.com", "u1"},    // ✓
        {"google.com", "u1"},        // 修 B2 后 ✓
        {"youtube.com", ""},          // 不匹配
        {"www.youtube.com", ""},     // 不匹配
        {"exact.example", "u3"},
        {"", ""},
    }
    for _, c := range cases {
        got, _ := ss.resolveTestURL(c.host)
        if got != c.want { t.Errorf("host=%q want=%q got=%q", c.host, c.want, got) }
    }
}

func TestGradeFromHistory(t *testing.T) {
    h := []C.DelayHistory{}
    for i := 0; i < 10; i++ {
        h = append(h, C.DelayHistory{Delay: 150, Time: time.Now()})
    }
    g, _, loss, med, _ := gradeFromHistory(h)
    if g != C.GradeA { t.Errorf("expected A got %v", g) }
    if loss != 0 { t.Errorf("expected 0 loss got %d", loss) }
    if med != 150 { t.Errorf("expected 150 median got %d", med) }

    // 50% 丢包
    for i := 0; i < 5; i++ {
        h = append(h, C.DelayHistory{Delay: 0})
    }
    g2, _, loss2, _, _ := gradeFromHistory(h)
    if g2 != C.GradeF { t.Errorf("expected F got %v", g2) }
    if loss2 != 33 { t.Errorf("expected 33%% loss got %d", loss2) }
}
```

### 5.2 `adapter/adapter_test.go`（新建）

- `TestProxy_URLTest_DoesNotPollutePrimary`（B6 修复后断言：传入非 primary URL 失败时，`proxy.AliveForTestUrl("")` 仍为 true）
- `TestProxy_URLTest_HEAD_Fallback`（mock HTTP server 第一次返回 405，验证降级 GET）

### 5.3 集成测试

`test/healthcheck_test.go` 新建：
- 创建 50 个 fakeProxy
- 每个 fakeProxy.URLTest 在不同延时下返回
- 启动 HealthCheck.check()
- 断言 `ExtraDelayHistories()` 每个 URL 都有 50 条记录
- 验证 `b.SetLimit(...)` 不超过预期并发

---

## 6. 实施顺序（PR 拆分建议）

| PR | 范围 | 文件数 | 风险 |
|---|---|---|---|
| **PR1 — bug fixes only** | 修 B1/B2/B3/B4/B5/B6/B7 | 4 个文件 | 低；只动 smart-select 与 adapter.go；不破坏既有 url-test |
| **PR2 — Grade + builtin expansion** | 2.1, 2.2(Grade), 2.5 builtin 扩展 + docs/config.yaml 文档 | 3 个文件 | 低；纯加法 |
| **PR3 — on-demand retest + AutoRules** | 2.4 retestSingle, 2.7 AutoRules, 2.8 auto-inject（默认关闭实验性开关） | 4 个文件 | 中；增加后台 goroutine 数 |
| **PR4 — REST API + Jobs** | 2.9 gradeRouter, 2.10 mount, 2.11 cache v2 | 4 个文件 | 低；新路由不影响旧路由 |
| **PR5 — tests + docs** | 5.1-5.3, `docs/config.yaml` smart-select 章节 | 多文件 | 无 |

每个 PR 独立可合，PR1 可以先合做应急修复。

---

## 7. 不在本次范围但建议后续做的

1. **dashboard 集成**：在 `metacubexd` / `zashboard` 加 "Grade 矩阵" 视图（与本仓库解耦）。
2. **WebSocket 推送**：分级变化时主动 push，避免 dashboard 频繁 poll。
3. **跨 provider 共享分级**：现在每个 provider 独立 URLTest，若用户有 3 个 provider 都包含同一节点，节点会被测 3 次。可在 `adapter.Proxy` 层加全局 cache key=`(proxyName, url)`，但实现复杂度高。
4. **分级机器学习**：根据 DNS 解析时间、TLS 握手时间、首字节时间等细分指标训练更精确的分级模型。
5. **地域 + 性能分级**：增加 `geo` 字段（HK / US / JP / SG）和 `category`（native / relay / transit）用于高级路由。

---

## 8. 关键文件 / 行号速查

| 概念 | 位置 |
|---|---|
| `Proxy.URLTest` 入口 | `adapter/adapter.go:166` |
| `Proxy.extra` per-URL 状态 | `adapter/adapter.go:38` |
| `HealthCheck.url / extra` | `adapter/provider/healthcheck.go:32, 33` |
| `registerHealthCheckTask` | `adapter/provider/healthcheck.go:68` |
| `builtinDomainGroups` 当前定义 | `adapter/outboundgroup/parser.go:255` |
| `SmartSelect.selectProxy` | `adapter/outboundgroup/smartselect.go:168` |
| `SmartSelect.fast` | `adapter/outboundgroup/smartselect.go:226` |
| `SmartSelect.NewSmartSelect` | `adapter/outboundgroup/smartselect.go:377` |
| `GroupBase.URLTest` | `adapter/outboundgroup/groupbase.go:237` |
| `GroupBase.healthCheck` | `adapter/outboundgroup/groupbase.go:302` |
| REST `/proxies/{name}/delay` | `hub/route/proxies.go:106` |
| REST `/group/{name}/delay` | `hub/route/groups.go:53` |
| REST router mount | `hub/route/server.go:127-135` |
| 鉴权 middleware | `hub/route/server.go:328` |
| Cache buckets | `component/profile/cachefile/cache.go:20-26` |
| CacheFile.SetSelected | `component/profile/cachefile/cache.go:33` |
| DefaultTestURL | `constant/adapters.go:62` |

---

**完成时间**：方案基于当前 `5184081 fix: socks4 readUntilNull unbounded memory allocation` 这一 commit，工作树含未提交的 `smart-select`。