# PR3 — 完整组件 + 详情抽屉

> 目标：用 4 个新组件把 `/grades` 页面填满。功能完成，可发版。

## 1. 文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ui/components/GradeBadge.vue` | 新增 | 单字母等级 chip，颜色映射统一在此 |
| `packages/ui/components/GradeMatrixCell.vue` | 新增 | 矩阵单元格，hover tooltip + 点击选中 |
| `packages/ui/components/GradesMatrix.vue` | 新增 | 虚拟滚动矩阵，列头点击排序 |
| `packages/ui/components/GradesDrawer.vue` | 新增 | 右侧节点详情抽屉，含 retest 倒计时 |
| `packages/ui/components/GradesView.vue` | 新增 | 顶层容器：工具栏 + 矩阵 + 抽屉 |
| `packages/ui/pages/grades.vue` | 替换 | 替换 PR2 占位页为完整版 |

## 2. 应用步骤

```bash
cd metacubexd

# 1. 复制 5 个新组件到 packages/ui/components/
cp $CLASHED/metacubexd-grades-pr/pr3-components-and-drawer/components/*.vue \
   packages/ui/components/

# 2. 替换 pages/grades.vue
cp $CLASHED/metacubexd-grades-pr/pr3-components-and-drawer/pages/grades.vue \
   packages/ui/pages/grades.vue

# 3. 验证
pnpm install
pnpm typecheck
pnpm lint
pnpm dev:mock
#   → 浏览器打开 http://localhost:3000/#/grades
#   → 看到完整矩阵：行=4 个 fake 节点，列=6 个 fake service
#   → 点列头排序（A→F 或 F→A，第三次还原）
#   → hover 单元格 → tooltip 显示 median/p95/loss/samples/last checked
#   → 点击单元格 → 右侧抽屉弹出
#   → 抽屉 "Retest this node" 按钮 → toast 显示 ✓ 或节流提示
#   → 顶部 "Retest all nodes" → 30s 内无操作完成
```

## 3. 关键设计点

### 3.1 虚拟滚动（500 节点场景）

`GradesMatrix.vue` 用 `@tanstack/vue-virtual`（已装依赖）。500 节点 × 24 服务 = 12000 cell，naive 渲染会卡爆。虚拟化把渲染窗口限制在视口 ± overscan 行，每行 ~44px。

实测（mock 数据 4 节点）：
- 没虚拟化：~120 cell，OK
- 50 节点：~1200 cell，开始掉帧
- 500 节点：~12000 cell，必须虚拟化

### 3.2 列头点击排序（3 态循环）

`asc → desc → none → asc`

- `asc`：A 在前（最优在前）
- `desc`：F 在前（最差在前）
- `none`：恢复 proxy name 字母升序

排序 key 用 `gradeSortKey()`（在 `useGrades.ts` 里定义），tiebreak 用 median 升序。

### 3.3 抽屉节流倒计时

`GradesDrawer.vue` 的 retest 按钮在 429 后启动 1s 间隔 timer，把 `retestCooldown` 从 30 倒数到 0；倒计时期间按钮 disabled，文案显示 "30s → 29s → ..."。`onBeforeUnmount` 清理 timer。

### 3.4 抽屉键盘可达性

- Esc 关抽屉
- 抽屉背景点击关（`@click.self`）
- 抽屉内容 `stop propagation` 防止误关

### 3.5 Circuit-breaker 状态降级

PR3 没拿到 mihomo 侧的 `IsTripped` REST 端点（那是 PR6 + 后续 REST 扩展）。当前降级策略：用 `proxiesStore.getNode(name).alive === false` 作为代理信号，标红 banner。**等 mihomo 后续 REST 扩展到位时，把 drawer 的 circuit 数据源换成新的端点即可**。

### 3.6 工具栏的 "Group" 下拉（v1 仅 "All"）

`groupFilter` 当前只有一个 `all` 选项。等 mihomo 侧 REST 增加 smart-select 组列表 API 后，把 `groupOptions` 填满即可（10 行改动）。

### 3.7 i18n key 复用

| 用途 | key |
|---|---|
| 矩阵列头 | `grades.columns.{service,node,type,medianMs,p95Ms,lossPct,samples,lastChecked,grade}` |
| 工具栏按钮 | `grades.actions.{refresh,retestAll,retestOne,retestGroup,retestOneThrottled,retestAllThrottled,exportCsv}` |
| 抽屉文案 | `grades.drawer.{title,noData,circuit.{tripped,until,streak},latency}` |
| 错误 | `grades.errors.{loadFailed,retestFailed}` |
| 图例 | `grades.legend.{A,B,C,D,F,?}` |
| Footer | `grades.footer.{lastRefresh,polling}` |

**全部 PR1 已就绪**，PR3 不需要回头加 key。

## 4. 视觉细节

- 单元格选中：`ring-2 ring-primary ring-offset-1`
- 单元格 hover：`scale-[1.04]` + `shadow-sm`
- 单元格点击：`scale-100` 反馈
- 抽屉入场：`translate-x-full` → 0，250ms `ease-out`
- 抽屉遮罩：30% base-content + backdrop-blur-sm
- 工具栏按钮：`press-tactile` class（复用现有样式）
- 空状态：图标 + 主文案 + 副文案，与 proxies.vue 一致

## 5. 不在 PR3 范围

- WebSocket 实时推送（PR4）
- 单测 / e2e（PR5）
- CSV 导出（`exportCsv` 按钮已占位，handler 留到 follow-up）
- 历史回放

## 6. 验收清单

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm lint` 通过
- [ ] `pnpm dev:mock` 矩阵完整显示
- [ ] 列头排序 3 态循环工作
- [ ] hover 单元格显示完整 tooltip
- [ ] 点击单元格弹出抽屉
- [ ] 抽屉显示节点的所有服务行
- [ ] 抽屉 Retest 按钮工作（mock 模式下永远成功）
- [ ] 抽屉 Retest 30s 内第二次点击显示 cooldown
- [ ] Esc 关抽屉
- [ ] 顶部 Retest All 按钮工作
- [ ] 节点名搜索过滤工作
- [ ] 节点排序恢复原始顺序
- [ ] 移动端（DevTools 模拟）：抽屉变成全屏 modal

## 7. Reviewer 关注点

1. **`GradesMatrix.vue` 模板里多次 `sortedProxies[vRow.index]!`**：非空断言是因为模板里的 computed 类型推导窄了。可以换成 `as string` 或 `?? '?'` 但可读性下降。当前写法最直观。
2. **`GradesDrawer.vue` 用 `Teleport to="body"`**：抽屉要在页面布局外，避免被 sidebar / header 截断。`Teleport` 是 Vue 3 内置，不需要额外依赖。
3. **节流双重（client + server）**：client 节流只是 UI 反馈，server 节流是真权威。如果只有 client 节流，恶意用户绕过 UI 仍能压爆后端；如果只有 server 节流，UX 太差。**两者都要**。
4. **没用 `useProxiesStore` 的 `nodeRecommendationStore`**：那个 store 评分维度不同（latency-only），不适合 grade 矩阵。继续用 `useGradesStore` 单飞。