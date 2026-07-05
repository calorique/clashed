# metacubexd fork 落地方案

> 在 `MetaCubeX/metacubexd` 之上 fork，依赖 mihomo 侧 PR4 新增的 REST 路由
> `/grades/*`。产出"节点按服务分级矩阵"页面。
>
> 同步对接的姊妹文档：
> - 总体方案：`METACUBEXD_GRADES_PLAN.md`
> - 接口契约（与 mihomo 仓 PR4 共享）：`API_CONTRACT.md`

## 当前状态（2026-07-06）

| 步骤 | 状态 |
|---|---|
| 总体方案（METACUBEXD_GRADES_PLAN.md） | ✅ 完成 |
| 接口契约（API_CONTRACT.md） | ✅ 完成 |
| PR1 — types + API + i18n + mock | ✅ 草稿完成，可粘贴 |
| PR2 — store + 占位页 + Sidebar | ✅ 草稿完成，可粘贴 |
| PR3 — 完整组件 + 抽屉 | ✅ 草稿完成，可粘贴 |
| PR4 — WebSocket 推送（可选） | ✅ 草稿完成，可粘贴 |
| PR5 — tests + README | ✅ 草稿完成，可粘贴 |
| **真 fork + push PR** | ⏸ **未做（GitHub clone 受 GFW 限速）** |

## 立即可做（等网络恢复后）

```bash
# 1. fork（一次性）
gh repo fork MetaCubeX/metacubexd --clone
cd metacubexd

# 2. 应用 5 个 PR（按 PR1 → PR5 顺序，每步独立 commit + 独立 PR）
#    每个 PR 的 README.md 里都有详细 apply checklist：
for pr in pr1-api-and-types pr2-page-and-nav pr3-components-and-drawer \
          pr4-realtime-ws pr5-tests-and-docs; do
  echo "=== $pr ==="
  cat $CLASHED/metacubexd-grades-pr/$pr/README.md
  # 按里面的步骤逐文件 cp / patch
done

# 3. 每个 PR 验证
pnpm typecheck && pnpm lint && pnpm dev:mock
pnpm test:unit
pnpm test:e2e   # 仅 PR5 后跑

# 4. 推 + 开 PR
git checkout -b feat/grades-pr1-api-types
git add ... && git commit -m "feat(grades): PR1 - API + types + i18n + mock"
git push -u origin feat/grades-pr1-api-types
gh pr create --title "feat(grades): PR1 - API + types + i18n + mock" \
             --body-file $CLASHED/metacubexd-grades-pr/pr1-api-and-types/README.md
# 重复 PR2-5
```

## 文件清单（按 PR 排序）

```
metacubexd-grades-pr/
├─ METACUBEXD_GRADES_PLAN.md       ← 顶层方案，~600 行
├─ API_CONTRACT.md                 ← 与 mihomo 仓 PR4 的接口契约，~150 行
├─ README.md                       ← 本文件
│
├─ pr1-api-and-types/              ← 地基层
│   ├─ README.md
│   ├─ types/grades.ts                                  (新增)
│   ├─ composables/useApi.grades.snippet.ts             (增量 patch)
│   ├─ composables/useApi.mock.snippet.ts               (增量 patch)
│   ├─ i18n/locales/en.json.snippet.json                (增量 patch)
│   └─ i18n/locales/zh.json.snippet.json                (增量 patch)
│
├─ pr2-page-and-nav/               ← 骨架层
│   ├─ README.md
│   ├─ stores/grades.ts                                 (新增)
│   ├─ composables/useGrades.ts                         (新增)
│   ├─ pages/grades.vue                                 (新增, 占位)
│   └─ components/Sidebar.grades.snippet.vue            (增量 patch)
│
├─ pr3-components-and-drawer/      ← 完整 UI
│   ├─ README.md
│   ├─ components/GradeBadge.vue                        (新增)
│   ├─ components/GradeMatrixCell.vue                   (新增)
│   ├─ components/GradesMatrix.vue                      (新增)
│   ├─ components/GradesDrawer.vue                      (新增)
│   ├─ components/GradesView.vue                        (新增)
│   └─ pages/grades.vue                                 (替换 PR2 占位)
│
├─ pr4-realtime-ws/                ← 实时推送（可选）
│   ├─ README.md
│   ├─ composables/useGradesStream.ts                   (新增)
│   └─ stores-grades.patch.ts                           (增量 patch 文档)
│
└─ pr5-tests-and-docs/             ← 测试与文档
    ├─ README.md
    ├─ composables/__tests__/useApi.grades.test.ts      (新增, 10 用例)
    ├─ stores/__tests__/grades.test.ts                  (新增, 10 用例)
    ├─ e2e/grades.spec.ts                               (新增, 6 用例)
    └─ README.grades.snippet.md                         (增量 patch)
```

## 关键决策摘要

| 决策 | 选择 | 备选 |
|---|---|---|
| 数据形状 | `Map<service, Map<proxy, result>>` | `Map<proxy, Map<service, result>>` |
| 轮询间隔 | 30s | 60s / 15s |
| Client 节流 | retestOne 30s / retestAll 5min | 不限 / 60s / 10min |
| 矩阵渲染 | 虚拟滚动（@tanstack/vue-virtual） | 分页 / naive 渲染 |
| 排序 | 列头 3 态 asc/desc/none | 单向 / 多列组合 |
| 抽屉模式 | Teleport + 右侧 slide-over | daisyUI drawer / 全屏 modal |
| WebSocket | 可选（PR4） | 必选 / 不做 |
| i18n | en + zh 全 PR1 就绪 | 后置 |
| 测试 | vitest 单测 + Playwright e2e | 仅有 e2e / 仅有单测 |
| Circuit breaker 数据源 | proxiesStore.alive（v1 降级） | 单独 REST 端点 |

## 时间估算（总工时）

| PR | 工时 |
|---|---|
| PR1 | 0.5 天 |
| PR2 | 0.5 天 |
| PR3 | 2 天 |
| PR4 | 0.5 天 |
| PR5 | 1 天 |
| **合计** | **~4.5 天** |

## 风险与回退

- **接口契约变更**：mihomo 侧 PR4 字段调整 → 集中在 `types/grades.ts` + `useApi.ts`，改 2 处
- **GitHub 限速**：clone 失败 → 已在本目录保留完整 PR 草稿；网络恢复后批量 apply
- **依赖 mihomo PR4 未合入**：先用 mock 模式开发；mihomo 合入后切换真实后端
- **WebSocket 不可用**：PR4 自动降级到 polling，用户无感

## 协作建议

- **5 个 PR 分开合**：每个独立 review、独立 revert、独立合入
- **PR1 是 blocking**：其余 4 个 PR 都依赖 PR1
- **PR4 是可选的**：mihomo 不实现 WS 时单独跳过，不影响 PR5
- **PR5 可以并到 PR3**：如果你 review 节奏快，可以把 PR5 的测试合到 PR3 里一起 review

## 跨仓协调

| 仓 | 文档 | PR 入口 |
|---|---|---|
| mihomo | `/Users/lambert/Workspace/clashed/MIHOMO_AUTO_TEST_PLAN.md` § 2.9 | PR4 (`hub/route/grades.go`) |
| metacubexd | 本目录 | PR1-5（按本目录顺序） |

**两个仓的接口契约对齐**：`API_CONTRACT.md`（本目录顶层）。任何字段调整在
mihomo 仓发 PR 时同步更新本文件。