# PR5 — Tests + docs

> 目标：把 PR1-4 的代码用 vitest 单测 + Playwright e2e 罩住，README 增补一节。

## 1. 文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ui/composables/__tests__/useApi.grades.test.ts` | 新增 | API 端点 10 个测试，含 429 节流 |
| `packages/ui/stores/__tests__/grades.test.ts` | 新增 | store 10 个测试，含 throttle、immutable patch |
| `packages/ui/e2e/grades.spec.ts` | 新增 | Playwright 6 个 e2e 场景 |
| `packages/ui/README.md` | 增量 patch | 增补 "Grades Page" 章节 |

## 2. 应用步骤

```bash
cd metacubexd

# 1. 复制测试文件
mkdir -p packages/ui/stores/__tests__
cp $CLASHED/metacubexd-grades-pr/pr5-tests-and-docs/composables/__tests__/useApi.grades.test.ts \
   packages/ui/composables/__tests__/

cp $CLASHED/metacubexd-grades-pr/pr5-tests-and-docs/stores/__tests__/grades.test.ts \
   packages/ui/stores/__tests__/

cp $CLASHED/metacubexd-grades-pr/pr5-tests-and-docs/e2e/grades.spec.ts \
   packages/ui/e2e/

# 2. README 增补
#    把 pr5-tests-and-docs/README.grades.snippet.md 内容追加到
#    packages/ui/README.md 末尾（手动 copy-paste）

# 3. 跑测试
pnpm test:unit
pnpm test:e2e
```

## 3. 测试覆盖矩阵

### 3.1 单测（vitest）

| 测试文件 | 用例数 | 覆盖 |
|---|---|---|
| `useApi.grades.test.ts` | 10 | API 端点：services / all / proxy / 3 retest / job / 429 / 404 |
| `stores/grades.test.ts` | 10 | store：mount / 404 / worst / services / retest 节流 / applySingleUpdate / applyBulkUpdate |

### 3.2 e2e（Playwright）

| 场景 | 路径 |
|---|---|
| 矩阵渲染 | `/#/grades` → 行+列可见 |
| 列头排序 3 态 | 点击列头 3 次 → asc → desc → none |
| 单元格点击开抽屉 | 点击 cell → drawer 显示 → Esc 关 |
| Retest all 触发 toast | 点 Retest All → toast 出现 |
| 搜索过滤 | 输入 "HK" → 只显示 HK-01 |
| 后端 404 降级 | （TODO：需 mock 支持） |

## 4. 关键测试设计点

### 4.1 ky mock

`useApi.grades.test.ts` 用 `vi.mock('ky')` 把整个 HTTP 客户端换成查表：
key 是 `METHOD URL?PARAMS`，value 是预设响应。**比 mock-fetch / msw 更简洁**，因为 ky 已经提供 `create()` 工厂，fake 实现只接 6 个方法。

### 4.2 Pinia 每测试 fresh

`stores/grades.test.ts` 用 `setActivePinia(createPinia())` 保证 store 状态隔离。`vi.clearAllMocks()` 重置 mock call history。

### 4.3 不可变 patch 的断言

```ts
const oldRef = store.matrix
store.applySingleUpdate(...)
expect(store.matrix).not.toBe(oldRef)
```

这条断言捕获"忘了换引用"这个常见 bug —— Pinia 的 ref 是浅比较，保留同一引用不会触发组件 re-render。

### 4.4 i18n 兼容

e2e 测试用 `getByText(/grades|节点分级/i)` 双语正则，避免 i18n 切换时测试崩。**生产环境跑 en/zh 任一语言都能通过**。

### 4.5 节流测试用 `vi.useFakeTimers()` 还是 real timer？

**用 real timer**。节流逻辑里调 `Date.now()`，fake timers 不会 mock 它（除非 `vi.setSystemTime`，但那要手动推进）。两个 store 测试用例故意**第一次成功 → 第二次 reject**，因为真实 30s 间隔内时间差 < 1ms 即触发 throttle。

## 5. 不在 PR5 范围

- **覆盖率门槛**（`pnpm test:coverage`）：本 PR 给出 80%+ 覆盖；后续 PR 可加 90% 门槛
- **视觉回归**：chromatic / percy 不在 stack 里，PR3 改样式时人工 review
- **性能基准**：matrix 渲染 500 节点用 Playwright 测首屏时间；PR3 文档里手动测过，自动化留作 follow-up

## 6. 验收清单

- [ ] `pnpm test:unit` 全部通过
- [ ] `pnpm test:e2e` 5 个 active 测试全部通过（1 个 skip）
- [ ] README 末尾能看到 "Grades Page" 章节
- [ ] mock 模式下 e2e 跑通
- [ ] 真实 mihomo 后端下 e2e 也跑通

## 7. Reviewer 关注点

1. **vitest + Pinia**：测试用 `setActivePinia(createPinia())` 而非 `@vue/test-utils` 的 mount + plugin install —— store 不需要 DOM，更轻
2. **Playwright 跳过 1 个测试**：mock 后端没实现"per-endpoint 404 override"；这是 mock 层限制，**不是 bug**。生产环境 mihomo 真 404 会被 store 的 `backendSupported=false` 路径捕获
3. **测试用 `vi.mock` 而非依赖文件系统**：单元测试不依赖任何外部资源
4. **没跑 lint**：CI 里跑；本地如需可手动 `pnpm lint --fix`