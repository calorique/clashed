# PR1 — API + types + i18n + mock（地基）

> 目标：把 mihomo 侧 PR4 的 `/grades/*` 端点接入客户端 lib 层。
> **不动任何 UI**，新文件 100% 在 lib / 类型 / 文案层，PR2 才有第一个可见组件。

## 1. 文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ui/types/grades.ts` | 新增 | `ServiceProbeResult`、`GradeService`、`JobStatus` 等 TS 类型 |
| `packages/ui/composables/useApi.grades.snippet.ts` | 增量 patch | 6 个新 API 函数（services / all / one / retest × 3 / job） |
| `packages/ui/composables/useApi.mock.snippet.ts` | 增量 patch | mock-mode 路由表 + 假数据生成 |
| `packages/ui/i18n/locales/en.json.snippet.json` | 增量 patch | 英文 `grades.*` i18n 键 |
| `packages/ui/i18n/locales/zh.json.snippet.json` | 增量 patch | 简体中文 `grades.*` i18n 键 |

## 2. 应用步骤（apply checklist）

```bash
# 在已经 clone 好的 metacubexd/ 根目录执行
cd metacubexd

# 1. 新增 types 模块
cp $CLASHED/metacubexd-grades-pr/pr1-api-and-types/types/grades.ts \
   packages/ui/types/grades.ts

# 2. 把 API 函数增量追加到 useApi.ts 末尾
#    打开 packages/ui/composables/useApi.ts，跳到 `proxyGroupLatencyTestAPI`
#    函数定义之后（~line 309），整段粘贴 useApi.grades.snippet.ts 内容
#    注意只粘贴 export 函数定义部分，前面的 import 要替换为 useApi.ts
#    现有的相对路径引用（'~/types/grades' 因为此文件就是用此路径）

# 3. 把 mock 路由注入 getMockData()
#    打开 packages/ui/composables/useApi.ts，找到 getMockData() 末尾的
#    `return {}` 兜底行之前。把 useApi.mock.snippet.ts 中 GRADES_MOCK_PATCH
#    的内容按 ts 模板字符串原样插入。同时需要把 mock 辅助函数（_gradeMockAll
#    等）放在文件顶部并确保 mock 模式下可访问——最简单方式是把它们 inline
#    进 getMockData() 的闭包。

# 4. 合并 i18n
jq -s '.[0] * .[1]' packages/ui/i18n/locales/en.json \
   $CLASHED/metacubexd-grades-pr/pr1-api-and-types/i18n/locales/en.json.snippet.json \
   > packages/ui/i18n/locales/en.json.new
mv packages/ui/i18n/locales/en.json.new packages/ui/i18n/locales/en.json
# 同样的命令对 zh.json 重做

# 5. 验证
pnpm install         # 让 nuxt prepare 重新生成 types/grades.ts 的引用
pnpm typecheck
pnpm lint
pnpm dev:mock        # 浏览器开 http://localhost:3000，DevTools console 试：
                     #   fetch('http://localhost:3000/grades/services').then(r=>r.json())
                     # 应返回 6 个 fake service
```

## 3. 关键设计点

### 3.1 错误处理：429 throttle 不重试

`useApi.grades.snippet.ts:55-78` 把 ky 抛出的 4xx/5xx 转成 `{ isThrottle: true, retry_after_ms, label }` 类型化错误。
**故意不自动重试**：限流是设计上的 UX（"X 秒后再试"比"自动重试到成功"更诚实）。

### 3.2 mock 路由表

按上游 useApi.ts 既有规则 —— 长路径必须先匹配。`grades/proxies/...` 的具体分支必须放在通用 `proxies/{name}` catch-all **之前**。本次 PR 的 mock patch 注释里写明了这一点（见 `useApi.mock.snippet.ts` 末尾）。

### 3.3 i18n 风格

- 命名空间：`grades.*`
- 插值用 `{name}` / `{seconds}` 等占位符，**不**用 `%s` 之类
- 中英文案对仗工整（标题 4 字 vs 4 字，按钮短句对齐）
- 错误文案带 `{message}` 占位符便于 caller 传错

## 4. 不在 PR1 范围

- 任何 `.vue` 组件
- Pinia store
- Sidebar 导航
- 路由配置（`pages/grades.vue` 还没建，路由自动不存在）

→ 这些全部 PR2 才动。

## 5. 验收清单

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm lint` 通过
- [ ] `pnpm dev:mock` 启动后浏览器 console 调
      `fetch('/grades/services').then(r=>r.json())` 返回 6 个 service
- [ ] mock 模式下 `fetch('/grades/proxies').then(r=>r.json())` 返回 24 条 grade
- [ ] i18n 文件通过 `jq . packages/ui/i18n/locales/en.json` 校验 JSON 合法
- [ ] `useApi.ts` 顶部 import 增加 `'./types/grades'`（如果 patch 模板里漏了）

## 6. Reviewer 关注点

1. **`useApi.ts` 增量行数**：~85 行新增 + ~30 行 mock + 6 行 import。整体可接受。
2. **类型与 mihomo 一致**：`ServiceProbeResult` 字段命名严格对齐 `API_CONTRACT.md` §2，字段类型一一对应。
3. **mock 数据分布**：HK-01 对所有服务都 50-80ms（人为"优等生"），twitter 对所有都 400ms+（人为"差等生"），便于测试矩阵排序逻辑。
4. **i18n 完整性**：所有 UI 渲染时会用到的 key 都在；将来 PR3 加新文案不用回头改 PR1。