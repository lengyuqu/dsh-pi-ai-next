# 验证范围

## 已验证环境

- macOS DSH desktop **0.2.2-rc.5**，内置 pi-ai SDK 1.3.0。
- Windows 11（x64）DSH desktop **0.2.2-rc.5**：构建、类型检查、31 项离线测试与公开发布审计全部通过。
- 适配后 SDK：`pi-ai-sdk-next` → `npm:@earendil-works/pi-ai@1.9.1`。
- 运行时兼容修正在 0.1.1 验证；0.1.2 是首次公开发行，保留相同运行时源码并补充许可、公开文档与发布检查。
- 0.2.0 在 macOS 上重跑全部检查：构建、类型检查、33 项离线测试与公开发布审计通过。SDK 升级的回归证据见下节。

## Windows 适配

- 测试启动器不再硬编码 macOS 路径，按 `DSH_ELECTRON` → `DSH_NODE_EXECUTABLE` → 平台默认位置解析 Electron。
- 保存回归测试的临时目录断言改为与 `realpath(tmpdir())` 比较：Windows 会在 `realpath` 时把 8.3 短名（`ADMINI~1`）展开为完整用户名，原先的前缀断言必然失败。
- `pnpm-workspace.yaml` 固定 `autoInstallPeers: false` 与 `verifyDepsBeforeRun: false`。pnpm 11 的隐式预检安装会在 `pnpm run` 前改写 `pnpm-lock.yaml` 并装入宿主 peer 包，破坏可复现构建。
- 未改动运行时适配器源码；Windows 与 macOS 加载同一份 `lib/adapter.js`。

## 自动检查

- SDK catalog 与 exhaustive compat-gate 类型检查。
- 33 项离线测试：真实 Host patch/Loader 选择与回滚；SDK public imports；Completions 文本、推理、usage、工具调用；错误分类与单次请求；截断/空输出；取消与超时；Anthropic signed-thinking 回放及禁用 threads；1.9 的 `reasoning_details` 签名增量合并与 `google-interactions` 拒绝。
- 新增保存回归：先用原宿主 ConfigEditor 复现错误，再验证桥接保存、新建 id-only patch、禁用后读取、reset、schema 拒绝、真实 home/CLI 冲突拒绝、激活失败回滚、无关条目转发及卸载清理。
- 保存回归使用真实宿主 ConfigEditor/profile 组合/YAML/文件锁及临时磁盘；仅 reconcile 用 fixture 替代，不声称自动操作了实际浏览器设置页。
- `lib/adapter.js.map` 仅引用相对源码，内嵌源码与公开 `src/` 一致。
- SDK 运行时导入使用独立别名，宿主核心依赖保持共享。

## SDK 1.7.0 → 1.9.1 回归

- 同一套 33 项离线测试在 1.7.0 与 1.9.1 下均通过；唯一的版本钉住断言随升级同步更新。
- 上游差异核对：新增 `google-interactions` 协议与 `google-ai-ultra` 目录键；`compat-schema` 与 `models` 类型声明未变；provider 数据 JSON 有 33 处变更，内置模型 1701 → 1699；provider 列表仍为 43 个，无增删。
- 发现并验证一个真实缺陷：1.7.0 丢弃「只带签名」的 `reasoning_details` 增量，1.9.1 会保留。用同一段 loopback 流分别跑两个 SDK，1.7.0 的回放签名只有文本条目，1.9.1 保留 `signature`。
- `google-ai-ultra` 不在 `builtinProviders()` 中（需要应用自备 Google OAuth 客户端），因此只作为端点记录，配置仍需显式写 `api`、`baseURL` 和模型。
- 未对 1.9 的新协议做真实网络调用；OAuth、图片输入与 Bedrock/Mistral/Vertex 仍沿用 0.1.4 的限制。

## 宿主演练

在测试宿主中完成：启用后同一 `llm-pi-ai` 条目加载新模块；禁用恢复内置模块；再次启用成功。已对测试配置进行预检，模型参数和凭据存储无需迁移。

个人配置、模型选择、profile 清单和备份不随仓库或 Release 发布。

## 真实网络回归（Windows）

在 Windows 11 + DSH desktop 0.2.2-rc.5 上，使用本机已配置的凭据，对 5 条供应商路由做了真实调用（不输出任何密钥内容）：

| 供应商 | 模型 | API | 结果 |
|---|---|---|---|
| openai | gpt-6-luna | openai-responses | 通过 |
| google | gemini-3.8-flash | google-generative-ai | 通过 |
| yjmaas | deepseek-v4.1-flash | openai-completions | 通过 |
| zai-coding-cn | glm-5.3 | openai-completions | 401 上游鉴权失败（凭据问题，非插件缺陷） |
| nvidia | deepseek-ai/deepseek-v4.1-flash | openai-completions | 410 上游已下线该模型（目录变更，非插件缺陷） |

已覆盖的协议路径：

- 文本流式输出，`text_delta` 增量分片正常。
- 多轮历史回放：第二轮正确引用第一轮内容。
- 工具调用：`stopReason: toolUse`，工具名与参数正确解析。
- 推理路径：reasoning 模型返回 thinking 增量。
- system prompt 生效。

`scripts/preflight.mjs` 对同一 profile 的 5 条路由报告 `catalogError: null`、`modelErrors: []`，全部可服务。

## 限制

- 上述真实回归是**个人环境单次验证**，不是可复现的 CI 检查；其他用户需用 `scripts/preflight.mjs` 预检自己的配置。
- 未覆盖 OAuth 登录/刷新流程、Codex SSE/WebSocket 传输、图片输入与 Bedrock/Mistral/Vertex 路由。
- 两个失败路由均由上游决定（鉴权、模型下线），未据此改动适配器。
- 离线测试只发往 loopback HTTP，不使用真实凭据，不代表供应商端到端认证。
- 桌面包不提供完整 DSH 类型声明，完整宿主源码类型检查不可用；类型检查仅覆盖 SDK catalog 和 exhaustive gates。
- 新 SDK 目录有模型增删，使用者需要预检自己的配置。
- 只支持声明的 DSH 版本；升级 DSH 前先禁用本插件。