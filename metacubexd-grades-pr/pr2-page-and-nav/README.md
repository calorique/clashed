# PR2 — Store + 占位页 + Sidebar 导航

> 目标：让 `/grades` 路由可达，store 能 mount / unmount，侧栏出现入口，PR3 在这个骨架上填矩阵组件。

## 1. 文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ui/stores/grades.ts` | 新增 | Pinia store：`services` / `matrix` / `activeJobs` / 轮询 / 节流 |
| `packages/ui/composables/useGrades.ts` | 新增 | 薄 façade + 颜色映射 + 排序辅助 |
| `packages/ui/pages/grades.vue` | 新增 | 占位页（PR3 替换为完整矩阵） |
| `packages/ui/components/Sidebar.vue` | 增量 patch | navItems 加入 `/grades` 入口（IconChartBar） |

## 2. 应用步骤

```bash
cd metacubexd

# 1. 新增 store 与 composable
cp $CLASHED/metacubexd-grades-pr/pr2-page-and-nav/stores/grades.ts \
   packages/ui/stores/grades.ts
cp $CLASHED/metacubexd-grades-pr/pr2-page-and-nav/composables/useGrades.ts \
   packages/ui/composables/useGrades.ts

# 2. 新增占位页
cp $CLASHED/metacubexd-grades-pr/pr2-page-and-nav/pages/grades.vue \
   packages/ui/pages/grades.vue

# 3. 应用 Sidebar patch（按 pr2-page-and-nav/components/Sidebar.grades.snippet.vue
#    中的 PATCH A / PATCH B 指示逐处修改）
#    注意：如果使用了 lazy import 模式（动态路由），需要在 pages 下也加
#    grades.vue 后 Nuxt 自动生成路由；metacubexd 的 pages 是自动注册。

# 4. 验证
pnpm install
pnpm typecheck
pnpm dev:mock
#   → 浏览器打开 http://localhost:3000/#/grades
#   → 应看到侧栏新增 "Grades" 入口（图标 IconChartBar）
#   → 进入页面：services=6, proxies=4, 最后刷新时间显示相对时间
```

## 3. 关键设计点

### 3.1 数据形状：`GradeMatrix = Map<service, Map<proxy, result>>`

**为什么按 service 外层**：矩阵 UI 按列渲染（每个 service 是一列），按 service 外层可以让 `cellOf(proxy, service)` 直接走 map.get 的 O(1) 查找。如果按 proxy 外层，每渲染一格就要遍历所有 service。

### 3.2 节流双层（client + server）

mihomo 侧的节流返回 429。客户端 store 也有**本地节流**：

- `retestOne`：30s 内不二次请求 → Promise.reject `{ isThrottle, retry_after_ms }`
- `retestAll`：5min 内不二次请求 → 同上

**为什么客户端也要节流**：server 限流会让用户白等一个 5xx/429 错误；client 限流让 button 直接 disabled 或显示 cooldown 倒计时，体验更顺。

### 3.3 Job 轮询

`postRetest` 返回后开 1s 间隔轮询 `/grades/jobs/{id}`，最多 30 次（≈30s）。job done/error 后 `loadAll()` 刷一次矩阵。

**为什么不 WebSocket？** 那是 PR4。当前 v1 走 polling 足够：单 job 30s 内必结束。

### 3.4 window focus refresh

在 `pages/grades.vue` 里用 `useWindowFocus()` + `useThrottleFn(5000)` 触发 `loadAll()`。store 里也挂了一个 listener 作 fallback（store 可能会在多页面复用）。

### 3.5 store mount/unmount 生命周期

- `mount()`：探测后端支持 → 加载 → 启轮询 → 挂 focus listener
- `unmount()`：停轮询 → 卸 listener
- `onScopeDispose()`：`useIntervalFn` 的 stop 也在此调，保证 Pinia store 被销毁时 timer 也释放

**为什么用 store 的 mount/unmount 而不是 composable onMounted**：
store 是个 Pinia 单例，但轮询 timer 是 per-page-instance 的资源。直接放在 page 里要每次进入页面都重置 interval；放在 store 里既能给其他组件用，也能在测试里手动启停。

### 3.6 占位页的可观察性

PR2 的占位页**故意**展示 `services.length` / `proxyNames.length` / 最后刷新相对时间 —— 这样 reviewer 进页面就能验证 store 加载流程跑通，无需等 PR3 才能看到。

## 4. 不在 PR2 范围

- 真正的矩阵渲染（PR3）
- 节点详情抽屉（PR3）
- 工具栏（组下拉、刷新、retest all 按钮）（PR3）
- 节点名搜索过滤（PR3）
- hover tooltip（PR3）

## 5. 验收清单

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm lint` 通过
- [ ] `pnpm dev:mock` 进 `/#/grades` 不报错
- [ ] Sidebar 出现 "Grades" 入口，图标是柱状图 IconChartBar
- [ ] 点 Sidebar 入口跳到 `/#/grades`
- [ ] mock 模式下页面显示 "services: 6, proxies: 4, last refresh: a few seconds ago"
- [ ] 网络断开（mock 关闭）进 `/#/grades` 显示 "Backend does not expose /grades"
- [ ] `useWindowFocus` 触发刷新（DevTools 切 tab 再切回 → 时间变化）
- [ ] 30s 后自动刷新一次（看 "last refresh" 时间戳）

## 6. Reviewer 关注点

1. **store 体积**：~220 行，可接受；PR3/4 会再扩
2. **`pivot()` 临时实现**：当前用 `(r as { proxy?: string }).proxy ?? r.service` 占位 —— PR3 实现完 `applyRowsToMatrix` 后这段会替换
3. **i18n key 在 `t('grades.title')` 而非 `t('grades')`**：与 zh.json 一致（i18n key 是 `grades.title`，不是 `grades`）
4. **Sidebar 排序**：把 `/grades` 放在 `connections` 之后、`traffic` 之前；这是 review 时唯一的"主观判断"点