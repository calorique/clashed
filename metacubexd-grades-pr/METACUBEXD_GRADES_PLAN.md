# metacubexd fork：增加 "节点按服务分级矩阵" 页面

> 在 `MetaCubeX/metacubexd` 之上 fork，依赖 mihomo 侧 PR4 新增的 REST 路由 `/grades/*`
> （接口契约见文末 §6）。
>
> 工作目录：`/Users/lambert/Workspace/clashed/metacubexd-grades-pr/`
> 提交建议：5 个 PR 依次合入，每个独立可编译运行。
>
> 前提：你已完成 `gh repo fork MetaCubeX/metacubexd --clone` 并 `cd metacubexd`。
> 本仓库主分支是 `main`；所有 PR 都基于 `main` 分叉。
>
> ⚠️ **当前推进状态**：GitHub clone 在本地受限于 GFW（curl 18 / early EOF），
> 尚未真正 fork。本目录保存的 **是可直接粘贴进 fork 的 PR diff 与新文件**，
> 等网络恢复后批量 apply 即可。

---

## 0. metacubexd 代码地图（仅看 `packages/ui/`）

| 路径 | 用途 | 本方案修改？ |
|---|---|---|
| `app.vue` | Nuxt 根入口 | ✗ |
| `nuxt.config.ts` | Nuxt 配置（CSR + hash router + PWA + i18n） | ✗ |
| `pages/*.vue` | 11 个页面：index/overview/proxies/rules/logs/connections/profiles/config/control/setup/traffic | **+1 新页面 `grades.vue`** |
| `layouts/{default,blank}.vue` | 侧栏布局 | ✗（侧栏挂载通过 `components/Sidebar.vue`） |
| `components/*.vue` | 50+ 组件 | **+3 新组件**：`GradeBadge`、`GradeMatrixCell`、`GradesDrawer` |
| `components/Sidebar.vue` | 侧栏导航 | **新增 "Grades" 项** |
| `composables/useApi.ts` | REST API 封装（ky + 鉴权） | **追加 `/grades/*` 调用** |
| `composables/useLatencyTest.ts` | 已有探活 composable | ✗（参考用） |
| `stores/proxies.ts` | Pinia store：proxies/latency/history | ✗（不混入 grades 数据；保持关注点分离） |
| `types/*.ts` | 类型定义 | **新增 `types/grades.ts`** |
| `i18n/locales/{en,zh,...}.json` | i18n 文案 | **追加 `grades.*` key**（PR1 必做） |
| `utils/*` | 工具函数 | ✗（沿用现有 `getLatencyClassName` 风格即可） |
| `__tests__/` `composables/__tests__/` | vitest 单测 | **追加 `grades*.test.ts`**（PR5） |
| `e2e/` | playwright | **追加 `grades.spec.ts`**（PR5） |

**关键约束**（来自 `nuxt.config.ts` + `useApi.ts`）：

1. **CSR-only**：`ssr: false` —— 所有 `import.meta.client` / `useFetch` 都按客户端处理
2. **hash 路由**：`router.options.hashMode = true` —— 链接一律 `#/grades`
3. **i18n 策略**：`strategy: 'no_prefix'`，无 URL 前缀；语言切换走 cookie
4. **API 调用模板**：见 `useApi.ts:243-310`，所有 API 函数命名 `xxxAPI()`，统一走 `useRequest()` → ky → 鉴权
5. **Pinia store 风格**：见 `stores/proxies.ts`，setup-style，`useXxxStore()`
6. **组件命名**：PascalCase，自动 import（`components: [{ path: '~/components', pathPrefix: false }]`）
7. **mock 模式**：`useApi.ts:50` 通过 `getMockData()` 拦截所有路径；新增 `/grades/*` 调用必须在这里 mock，否则 dev:mock 跑不起来

---

## 1. 总目标与范围

### 1.1 功能目标（用户视角）

1. **新页面 `/grades`**：一个**节点 × 服务**的二维矩阵。行 = 节点，列 = 内置服务（github / google / openai / ...），每格显示节点对该服务的 Grade 字母 + 颜色 + hover 时显示 median/p95/loss%。
2. **筛选 / 排序**：点列头按该服务 Grade 排序；顶部下拉切换显示哪个 smart-select 组；搜索框按节点名过滤。
3. **详情抽屉**：点节点或格子弹出右侧抽屉，显示该节点对所有服务的完整 `ServiceProbeResult`（含 median / p95 / loss% / stdev / last_checked 时间）和当前熔断 / 失败 streak 状态。
4. **手动重测**：抽屉里有 "Retest this node" 按钮 → `POST /proxies/{name}/retest`；页面顶部有 "Retest all" 按钮 → `POST /proxies/retest`。
5. **轮询刷新**：默认 30s 拉一次 `/proxies/grades?service=...`；窗口 focus / 路由切换 / 点刷新按钮也触发拉取。
6. **可选 WebSocket 推送**：见 PR4。当前 v1 仅轮询；预留事件钩子以便后续接 kernel 推送。
7. **i18n**：英文 + 简体中文双语全部新文案。
8. **mock 模式支持**：dev:mock 跑得起来，便于无 mihomo 后端时开发。

### 1.2 非目标

- 不重写任何已有页面
- 不动 `stores/proxies.ts`（grades 数据独立 store，关注点分离）
- 不引入新的 UI 框架（继续 daisyUI + tailwind）
- 不动路由 / Nuxt config
- 不做深链 / 分享 URL（v1）

---

## 2. REST 接口契约（前置依赖：mihomo PR4）

> mihomo 侧 PR4 还未发，本文件假定接口如下。如有变更以 mihomo 实际合入的代码为准。

| Method | Path | 响应 | 节流 |
|---|---|---|---|
| `GET` | `/grades/services` | `{ services: [{ id, domains:[], url }] }` | 任意 |
| `GET` | `/grades/proxies?service=github` | `{ grades: ServiceProbeResult[] }` | 任意 |
| `GET` | `/grades/proxies/{name}` | `{ name, grades: ServiceProbeResult[] }` | 任意 |
| `POST` | `/grades/proxies/{name}/retest` | `202 { id, state: 'queued' }` | 1/30s |
| `POST` | `/grades/proxies/retest` | `202 { id, state: 'queued' }` | 1/5min |
| `POST` | `/grades/group/{name}/retest` | `202 { id, state: 'queued' }` | 1/min |
| `GET` | `/grades/jobs/{id}` | `{ id, state, started_at, ended_at?, error? }` | 任意 |

### 2.1 `ServiceProbeResult` JSON schema

```ts
interface ServiceProbeResult {
  service:        string     // "github"
  url:            string     // "https://github.com"
  samples:        number     // 总采样数（含失败）
  alive_samples:  number     // 成功采样数
  loss_pct:       number     // 0–100
  median_ms:      number     // 中位数延迟 ms（0 表示无成功样本）
  p95_ms:         number
  stdev_ms:       number
  last_delay_ms:  number
  grade:          'A' | 'B' | 'C' | 'D' | 'F' | '?'
  last_checked:   string     // ISO8601
}
```

### 2.2 客户端容错策略

- 字段缺失：`grade = '?'`，其余字段 0 / 空串
- 后端 404（mihomo 旧版没实现）：整页降级为 "Backend does not expose /grades" 提示
- 后端 5xx：toast 报错 + 保留旧数据
- 网络超时（ky 5s）：toast 报错 + 保留旧数据

---

## 3. 总体架构

```
pages/grades.vue
  ├─ useGradesStore()            ← 新 store, PR2
  │    ├─ services: Ref<GradeService[]>
  │    ├─ grades:   Ref<Map<proxyName, Map<serviceId, ServiceProbeResult>>>
  │    ├─ jobs:     Ref<Map<jobId, JobStatus>>
  │    ├─ loadAll() / loadProxy(name) / retest(...) / poll()
  │    └─ startPolling() / stopPolling()
  ├─ components/GradesView.vue   ← 顶层容器组件 (PR3)
  │    ├─ 顶部工具栏：组下拉、刷新、retest all
  │    ├─ GradesMatrix.vue      ← 二维表格 (PR3)
  │    │    └─ 每格 = GradeMatrixCell.vue (PR3)
  │    └─ GradesDrawer.vue      ← 节点详情抽屉 (PR3)
  └─ composables/useGrades.ts   ← 兼容性 composable, 封装 store

composables/useApi.ts            ← 追加 fetchGradesAPI / retestProxyGradesAPI / ... (PR1)
types/grades.ts                  ← ServiceProbeResult / JobStatus / GradeService 类型 (PR1)
composables/__tests__/useApi.grades.test.ts  ← mock 路径单测 (PR5)
```

**为什么不直接用现有 `useProxiesStore`？**

| 维度 | proxies | grades |
|---|---|---|
| 数据形状 | 节点粒度（每节点含 history / latency / type） | (节点, 服务) 二维，每格 9 个字段 |
| 刷新频率 | window focus + 30s 节流 | 30s 轮询（更激进） |
| 节流 | 用户操作触发（手动测试） | 系统持续写入 |
| 容量 | 50–500 节点 × 5–10 字段 | 50–500 节点 × 24 服务 × 10 字段（潜在 12k 行） |
| 消费方式 | 列表 / 卡片 | 二维矩阵 + hover tooltip |

混进同一个 store 会让 `proxiesStore` 的 getter 复杂化（getLatencyByName 现在按 url 拿，加 services 维度会让 cache key 爆炸）。**分离干净**。

---

## 4. PR 拆分与依赖图

```
        ┌─────────────────────────────────────────────┐
        │  PR1: API + types + i18n + mock (地基)      │
        │  —— 不引入任何 UI，新文件全部在 lib 层 ——  │
        └──────────────────────┬──────────────────────┘
                               ▼
        ┌─────────────────────────────────────────────┐
        │  PR2: store + 页面骨架 + Sidebar 导航       │
        │  —— 矩阵页能打开、表格 placeholder ——       │
        └──────────────────────┬──────────────────────┘
                               ▼
        ┌─────────────────────────────────────────────┐
        │  PR3: 完整组件 + 抽屉 + 工具栏 + 轮询       │
        │  —— 功能完成，可发版 ——                     │
        └──────────────────────┬──────────────────────┘
                               ▼
        ┌─────────────────────────────────────────────┐
        │  PR4: WebSocket 实时推送（可选 / 增强）     │
        │  —— 后端需新增 /grades/ws，否则 polling ——  │
        └──────────────────────┬──────────────────────┘
                               ▼
        ┌─────────────────────────────────────────────┐
        │  PR5: 单测 + e2e + README 增补              │
        └─────────────────────────────────────────────┘
```

| PR | 文件数 | 新文件 | 修改文件 | 风险 | 可独立合？ |
|---|---|---|---|---|---|
| **PR1** | 4 | `types/grades.ts` | `composables/useApi.ts`、`i18n/locales/en.json`、`i18n/locales/zh.json` | 极低 | ✅ |
| **PR2** | 3 | `stores/grades.ts`、`pages/grades.vue`（占位）、`composables/useGrades.ts` | `components/Sidebar.vue` | 低 | ✅ |
| **PR3** | 4 | `components/GradesView.vue`、`components/GradesMatrix.vue`、`components/GradeMatrixCell.vue`、`components/GradesDrawer.vue` | `pages/grades.vue` | 中 | ✅ |
| **PR4** | 1 | `composables/useGradesStream.ts` | `stores/grades.ts` | 低 | ✅（特性开关） |
| **PR5** | 3 | `composables/__tests__/useApi.grades.test.ts`、`e2e/grades.spec.ts`、`packages/ui/README` 段 | `stores/__tests__/grades.test.ts` | 极低 | ✅ |

---

## 5. 文件清单（按 PR 排序）

每节的子目录里都有完整的可粘贴文件。结构：

```
metacubexd-grades-pr/
├─ METACUBEXD_GRADES_PLAN.md     ← 本文件
├─ API_CONTRACT.md               ← §6 接口契约（与 mihomo 仓 PR4 同步）
├─ pr1-api-and-types/
│   ├─ types/grades.ts                                  (新增)
│   ├─ composables/useApi.grades.snippet.ts             (增量 patch)
│   ├─ i18n/locales/en.json.snippet.json                (增量 patch)
│   └─ i18n/locales/zh.json.snippet.json                (增量 patch)
├─ pr2-page-and-nav/
│   ├─ stores/grades.ts                                 (新增)
│   ├─ composables/useGrades.ts                         (新增)
│   ├─ pages/grades.vue                                 (新增, 占位)
│   └─ components/Sidebar.grades.snippet.vue            (增量 patch)
├─ pr3-components-and-drawer/
│   ├─ components/GradesView.vue                        (新增)
│   ├─ components/GradesMatrix.vue                      (新增)
│   ├─ components/GradeMatrixCell.vue                   (新增)
│   ├─ components/GradesDrawer.vue                      (新增)
│   └─ pages/grades.vue                                 (替换 PR2 占位)
├─ pr4-realtime-ws/
│   └─ composables/useGradesStream.ts                   (新增)
├─ pr5-tests-and-docs/
│   ├─ composables/__tests__/useApi.grades.test.ts      (新增)
│   ├─ stores/__tests__/grades.test.ts                  (新增)
│   ├─ e2e/grades.spec.ts                               (新增)
│   └─ README.grades.snippet.md                         (增量 patch)
└─ apply-cheatsheet.sh           ← 一键 apply 脚本（待 PR1 文件 review 完再生成）
```

---

## 6. 接口契约（同步给 mihomo 仓 PR4 的姊妹文件）

详见同目录 `API_CONTRACT.md`。重点：

- `grade` 字段统一为单字符大写字母 `A/B/C/D/F/?`（与 mihomo `Grade.String()` 一致）
- 时间字段全 ISO8601 UTC
- 失败时 `median_ms = p95_ms = stdev_ms = last_delay_ms = 0`，`alive_samples = 0`
- `samples < 3` 时 `grade = '?'`
- 路由全部走 mihomo 原 `/grades/*`（已落在 `hub/route/server.go` 的 PR4 计划里）

---

## 7. 验证步骤（每个 PR 合入后跑一遍）

```bash
# 在 metacubexd/ 根目录
pnpm install
pnpm typecheck            # vue-tsc --noEmit
pnpm lint                 # eslint --fix
pnpm test:unit            # vitest run --exclude='e2e/**'
pnpm dev                  # 浏览器开 http://localhost:3000/#/grades
pnpm dev:mock             # 无后端也能跑（mock 模式下 services / grades 全部返假数据）
pnpm build                # nuxt build
pnpm test:e2e             # vitest run e2e/
```

端到端验证清单：

- [ ] `/grades` 路由可达，侧栏出现 "Grades" 入口
- [ ] 矩阵加载成功时显示节点 × 服务网格
- [ ] 节点名 / 服务列双向排序工作
- [ ] hover 单元格显示 tooltip（median / p95 / loss%）
- [ ] 点击单元格 / 节点名打开右侧抽屉
- [ ] 抽屉 "Retest this node" 按钮触发 POST → toast 显示 job id → 1-2s 后矩阵更新
- [ ] "Retest all" 触发全量重测 → 5min 内重复点击被节流（toast 提示）
- [ ] 后端 404 / 5xx 时显示降级提示，不崩溃
- [ ] dev:mock 模式下所有交互可用
- [ ] i18n：英文 ↔ 中文切换文案全部翻译
- [ ] window focus → 自动 refresh
- [ ] 路由切到 /proxies 再切回 /grades → 数据新鲜

---

## 8. 不在本方案范围（建议后续做）

1. **导出 / 截图**：当前矩阵可导出 CSV / PNG（用 d3 / html2canvas）
2. **历史回放**：保留每节点的 grade 时序变化（需要 mihomo 侧持久化）
3. **分组视图**：按地域（HK / US / JP）筛选
4. **告警**：grade 跌到 D/F 时桌面通知（用 Notification API）
5. **对比模式**：两个时间点的 grade 矩阵并排 diff（高阶）

---

## 9. 关键风险与回退

| 风险 | 触发条件 | 回退 |
|---|---|---|
| mihomo PR4 接口变更 | 字段命名调整 | 集中在 `types/grades.ts` + `composables/useApi.ts`，改两处 |
| 服务数量爆炸（24 builtin × 500 节点 = 12k cell） | 用户配置过多 | 引入虚拟滚动（`@tanstack/vue-virtual` 已装）；PR3 实现 |
| Pinia store 太大 | 12k 行的 `grades` map | 改为按需 lazy load：`loadProxy(name)` 时拉单节点数据 |
| i18n 漏翻 | 翻译 review 不严 | PR5 加 lint 规则：所有 `t('grades.*')` key 在 en/zh 都必须有 |
| Sidebar 拥挤 | 加了 Grades 入口 | 用折叠分组（Proxies / Tools / Diagnostics 三组） |
| 后端 WebSocket 不存在 | mihomo 没实现 | PR4 用 polling fallback，feature flag 控制 |

---

## 10. 时间估算

| PR | 工时（含 review） | 备注 |
|---|---|---|
| PR1 | 0.5 天 | 全 lib 层，无 UI |
| PR2 | 0.5 天 | store + 占位页 + nav |
| PR3 | 2 天 | 矩阵组件 + 抽屉 + 轮询是最重的一块 |
| PR4 | 0.5 天 | 可选 |
| PR5 | 1 天 | 测试与文档 |
| **合计** | **~4.5 天** | |

---

**最后更新**：与 `MIHOMO_AUTO_TEST_PLAN.md` PR4（REST 路由）接口对齐