# PR4 — WebSocket 实时推送（可选 / 增强）

> 目标：让矩阵在节点 grade 变化时**即时**刷新，无需等 30s 轮询。
> **降级优雅**：后端无 WS 实现时自动 fallback 到轮询，用户无感。

## 1. 文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `packages/ui/composables/useGradesStream.ts` | 新增 | WS 连接管理 + 重连 + 心跳 |
| `packages/ui/stores/grades.ts` | 增量 patch | 加 `applySingleUpdate` / `applyBulkUpdate` / `applyCircuitEvent` 三个 action |

## 2. 应用步骤

```bash
cd metacubexd

# 1. 复制 composable
cp $CLASHED/metacubexd-grades-pr/pr4-realtime-ws/composables/useGradesStream.ts \
   packages/ui/composables/useGradesStream.ts

# 2. 给 stores/grades.ts 加 3 个 action：
#    - applySingleUpdate(proxy, service, result)
#    - applyBulkUpdate(results: ServiceProbeResult[])
#    - applyCircuitEvent(proxy, { tripped_until, fail_streak })
#    每个 ~10 行，直接操作 matrix.value（不可变替换以触发响应）
#    （完整 patch 在 pr4-realtime-ws/stores-grades.patch.ts 里）

# 3. 在 pages/grades.vue 里挂载
#    在 setup() 加：
#      const endpointStore = useEndpointStore()
#      useGradesStream({
#        baseURL: endpointStore.currentEndpoint?.url ?? '',
#        secret: endpointStore.currentEndpoint?.secret,
#        enabled: gradesStore.backendSupported,
#      })
#    卸载由 onScopeDispose 自动处理（composable 内置）
```

## 3. 关键设计点

### 3.1 重连策略（指数退避）

| 第 N 次断线 | 重试延迟 |
|---|---|
| 1 | 1s |
| 2 | 2s |
| 3 | 5s |
| 4 | 10s |
| 5 | 30s |
| 6 | **放弃，fallback 轮询** |

**为什么放弃后不报错**：用户仍然能通过 30s 轮询拿到非实时的 grade。**没有 WS 体验稍逊，但功能完整**。比"持续刷日志报错"友好。

### 3.2 心跳 + 看门狗

- 服务器每 30s 发 `{type:"ping"}`
- 客户端必须 60s 内至少收到一个 ping，否则视为断线
- 看门狗每 10s 检查一次
- 收到 ping 后客户端**必须**回 `{type:"pong"}`（后端契约 §10 要求）

### 3.3 鉴权：query 参数而非 header

浏览器 WebSocket API 不允许自定义 header。把 secret 放在 `?token=` query：

```
ws://192.168.1.5:9090/grades/ws?token=xxx
```

mihomo 服务端 mihomo 侧需要识别 `?token=` query（已在 `hub/route/server.go` 的 SSE log stream 用过类似模式，可参考）。

### 3.4 store 的 action 是同步、O(1) 局部替换

```ts
function applySingleUpdate(proxy: string, service: string, result: ServiceProbeResult) {
  let inner = matrix.value.get(service)
  if (!inner) {
    inner = new Map()
    matrix.value.set(service, inner) // 直接 mutate inner 是 OK 的
    matrix.value = new Map(matrix.value) // 但外层要换引用触发 reactive
  }
  inner.set(proxy, result)
  inner = new Map(inner) // 同上
  matrix.value.set(service, inner)
  matrix.value = new Map(matrix.value)
  lastLoadedAt.value = new Date()
}
```

**关键：每次 mutation 都要换引用** —— Pinia 的 ref 是浅比较；保留同一引用不会触发组件 re-render。

### 3.5 节流与 WS 共存

WS 不改变节流逻辑。retest 仍走 HTTP POST（拿到 job id），job done 由后端通过 WS push 一个 `grade.bulk` 触发 store 更新。这样：
- HTTP 是 retest 的请求通道
- WS 是 grade 变更的下行通道
- 单一职责，调试容易

## 4. 验收清单

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm lint` 通过
- [ ] mihomo 实现 `/grades/ws` 后，浏览器 DevTools Network → WS 看到连接
- [ ] 节点 grade 变化时矩阵实时刷新（< 1s 延迟）
- [ ] 后端断开 WS 5s 后客户端自动重连
- [ ] 后端 WS 关闭 5 次后客户端停止重连，回退到轮询
- [ ] DevTools console 无未处理异常
- [ ] `pnpm dev:mock` 下（无 WS）composable 安静地不工作，不报错

## 5. Reviewer 关注点

1. **`useGradesStream` 返回 readonly refs**：防止调用方误改内部状态
2. **`onScopeDispose(disconnect)`**：避免组件卸载后 timer / socket 泄漏
3. **没有把 WS 状态暴露到 store**：因为 WS 重连是组件内部细节；store 只接收事件
4. **PR4 是可选项**：如果 mihomo 短期不实现 WS，把 stores/grades.ts 的 3 个 action 与 useGradesStream.ts 单独保留即可；不挂载到页面等于不启用