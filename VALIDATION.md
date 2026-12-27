# 验证范围

## 已验证环境

- Windows 11（x64）DSH desktop **0.4.0-rc.1**（0.5.0 验证）：构建、类型检查、46 项离线测试与真实 profile 的 3 条路由预检通过；内置 pi-ai SDK **1.11.0**。
- macOS DSH desktop **0.3.0-rc.4**，内置 pi-ai SDK 1.9.0（插件 0.4.0 及更早版本的验证环境）。
- Windows 11（x64）DSH desktop **0.2.2-rc.5**（0.1.4 时验证）：构建、类型检查、离线测试与公开发布审计全部通过。
- 适配后 SDK：`pi-ai-sdk-next` → `npm:@earendil-works/pi-ai@1.12.0`。
- 运行时兼容修正在 0.1.1 验证；0.1.2 是首次公开发行，保留相同运行时源码并补充许可、公开文档与发布检查。
- 0.2.0 在 macOS 上重跑全部检查：构建、类型检查、33 项离线测试与公开发布审计通过。SDK 升级的回归证据见下节。
- 0.3.0 在 macOS 上重跑全部检查：构建、类型检查、35 项离线测试与公开发布审计通过，并对真实 profile 的 5 条路由做了预检。

## Windows 适配

- 测试启动器不再硬编码 macOS 路径，按 `DSH_ELECTRON` → `DSH_NODE_EXECUTABLE` → 平台默认位置解析 Electron。
- 保存回归测试的临时目录断言改为与 `realpath(tmpdir())` 比较：Windows 会在 `realpath` 时把 8.3 短名（`ADMINI~1`）展开为完整用户名，原先的前缀断言必然失败。
- `pnpm-workspace.yaml` 固定 `autoInstallPeers: false` 与 `verifyDepsBeforeRun: false`。pnpm 11 的隐式预检安装会在 `pnpm run` 前改写 `pnpm-lock.yaml` 并装入宿主 peer 包，破坏可复现构建。
- 未改动运行时适配器源码；Windows 与 macOS 加载同一份 `lib/adapter.js`。

## 自动检查

- SDK catalog 与 exhaustive compat-gate 类型检查。
- 46 项离线测试（0.5.0 起；0.4.0 时 43 项，0.3.0 时 35 项）：真实 Host patch/Loader 选择与回滚；SDK public imports；Completions 文本、推理、usage、工具调用；错误分类与单次请求；截断/空输出；取消与超时；Anthropic signed-thinking 回放及禁用 threads；`reasoning_details` 签名增量合并与 `google-interactions` 拒绝；Google `thinkingConfig` / `requiresToolCallId` 落地；请求图片默认 2000px 及路由/目录覆盖；Gemini 工具调用 thought-signature 的流式捕获与下一轮回放；配置保存桥的 11 项回归；只读更新检测。
- `lib/adapter.js.map` 仅引用相对源码，内嵌源码与公开 `src/` 一致。
- SDK 运行时导入使用独立别名，宿主核心依赖保持共享。

## DSH 0.3.0-rc.4 → 0.4.0-rc.1 适配（0.5.0）

- 运行宿主为 Windows 11 上的 DSH desktop **0.4.0-rc.1**（`Runtime.getVersion` 确认），内置 pi-ai **1.11.0**、Cordis **4.3.0**、`cordis-plugin-loader` / `cordis-plugin-include` **1.3.0**、schemastery **3.21.0**。
- `upstream/` 刷新为宿主随附 `@deepseek-ai/dsh-llm-pi-ai@0.4.0-rc.1` 的 19 个源文件与清单，`SHA256SUMS` 重新生成。逐文件对比旧快照：12 个文件变化、7 个逐字节不变；大部分差异是把长注释压成 README 引用，实际代码变化为 Google 兼容门新增 `thinkingConfig`/`requiresToolCallId`、请求图片默认宽高 2000px、`schema_enforcement_failed` 归类为 `SERVER`，以及目录/错误文案的细节。
- 通读 0.4 线升级指南并核对使用面：`v0.4.0-alpha.1` 的 pi-ai 1.11 目录变更已纳入迁移说明；Cordis 关联服务冒号键名、监听器 `EventOptions` 在本插件中没有受影响写法；`v0.4.0-alpha.2` 的 `std:timer` 与 `ctx.agents.create()` 未被本插件使用；`v0.4.0-alpha.3` 的 LLM 类型映射声明迁移只影响 `.d.ts`，本插件没有 `declare module '@deepseek-ai/dsh-llm'`。
- 支持范围改为 `>=0.4.0-rc.1 <0.5.0-0`，用宿主自带 semver 断言 0.4.0-rc.1 / rc.2 / 0.4.0 / 0.4.7 接受，0.5.0 及其预发布与 0.3.x 拒绝。所有 DSH peer 与 Cordis 系列版本跟随宿主。
- 隔离 alias 与 devDependency 升到 `@earendil-works/pi-ai@1.12.0`，锁文件同步；`scripts/build.mjs` 的版本门禁与 typecheck 提示随之更新。exhaustive compat gates 在 1.12.0 下通过，`provider-data.generated.ts` 的 provider 集合/端点与 1.12.0 `builtinProviders()` 对齐（`google-ai-ultra` 仍只记录端点）。
- **宿主补丁移植**：宿主内置 1.11.0 的 `dist/api/openai-completions.js` 与 npm 1.11.0 不同，正是 Gemini tool-call `extra_content.google.thought_signature` 的捕获与回放补丁。隔离 alias 不会自动获得宿主包补丁，因此新增 `src/pi-ai-gemini-patch.ts`，通过 `node:module` 的 `registerHooks` 在 `openai-completions` 懒加载前改写隔离 alias 对应模块的两处源码。补丁有幂等标记，识别到 SDK 已修复时不改写，源码布局不匹配时抛错；loopback 测试断言第一轮流中的 `extra_content` 进入 replay state，第二轮请求原样带回。
- **配置保存桥仍然必要**：0.4.0-rc.1 的 Host ConfigEditor 仍会先复现原版 override 错误，桥接后 11 项保存/回滚/冲突测试全部通过；`Context.root` 仍为 Symbol。
- Anthropic 全历史回放强制与 `anthropicMessagesStreams()` 接入保留，Anthropic 目录与自定义路由测试通过；registry 仍以 `fiber.state === 2` 判断 ACTIVE（Cordis 4.3 也不导出 `FiberState`）。
- 验证结果：`pnpm run build` 通过（adapter SHA-256 `7d3cecae1fe7446849866c3a1d0038f09b560500f19b897296f52908feb1252a`，provider-row SHA-256 `5528d933e8670fab8879fdf8255e26291f87b80a1fd98d483469c3c35a464e07`）；`pnpm run typecheck` 通过；`pnpm test` 46/46 通过。
- 用真实 profile 的 `cordis.patch.yml` 跑 `scripts/preflight.mjs`：3 条已配置路由（`zai-coding-cn` 2 个模型、`openai` 4 个、`google` 3 个）全部 `catalogError: null`、`modelErrors: []`。预检只读配置，不访问供应商；本轮未发起真实网络模型调用。

## 0.4.0：兼容范围与 Claude Code 工具名

- 兼容范围改为 `>=0.3.0-rc.1 <0.4.0-0`，并用宿主自带的 semver 断言：0.3.0-rc.1 / rc.2 / rc.3 / rc.4 / 0.3.0 / 0.3.7 接受，0.4.0 及其预发布拒绝，0.2.x 拒绝。
- rc.4 宿主适配器 19 个源文件与 rc.3 逐字节相同，Cordis 仍 4.2.1；升级指南无 rc.3/rc.4 段落。
- pi-ai 最新仍为 1.10.0，无 SDK 可升。
- Anthropic 协议改由 `anthropicMessagesStreams()` 构建以应用 `claudeCodeToolNames`；构建产物断言覆盖该接入。
- 真实 profile 预检 4 条路由全部可服务；Anthropic 目录 16 个模型仍全部强制 `supportsMessageThreads: false`（全历史回放未被新接入破坏）。

## 更新检测（0.3.5）

- 宿主 `pluginManager.listVersions()` 对 Git 安装的包直接拒绝，因此改为读取 GitHub Releases API 的最新 Release 并与当前版本比较。
- 6 项离线测试覆盖：版本解析与 SemVer 优先级（含预发布、build 元数据、数字标识符排序）、Release 载荷解析、无 Release 时的 404、HTTP 500、畸形 tag、网络异常、超大响应体拒绝。
- 测试中的 Release 接口是 loopback fixture，**不访问 GitHub**；真实调用在本地验证时确认能正确识别当前版本已是最新。
- 请求边界：10 秒超时、`redirect: 'error'`、响应体上限 256 KiB、固定 API 地址，失败一律转成 `error` 字段而非抛异常。

## DSH 0.3.0-rc.2 → 0.3.0-rc.3

- 宿主适配器 19 个源文件与 rc.2 **逐字节相同**，宿主仍内置 pi-ai 1.9.0；升级指南也没有 rc.3 段落，说明无破坏性变更。
- 实际变化在 Cordis 运行时：`cordis` 4.2.0 → 4.2.1，`cordis-plugin-loader` 1.2.0 → 1.2.1，`cordis-plugin-include` 1.2.0 → 1.2.1。
- 顺带修正一处过时声明：`@deepseek-ai/cordis-plugin-include` 原写 `~1.1.0`，宿主自 rc.2 起已是 1.2.x，现改为 `~1.2.1`。
- 35 项离线测试（含 11 项配置保存测试）在 rc.3 宿主下全部通过；真实 profile 预检全部可服务；`Context.root` 在 cordis 4.2.1 中仍为 Symbol，符号访问有效。
- `engines.dsh` 保持 `^0.3.0-rc.1`，覆盖 rc.1 / rc.2 / rc.3。

## DSH 0.3.0-rc.1 → 0.3.0-rc.2

- 宿主适配器源码只有一行变化，且是文档链接（`catalog.ts` 里 `notes/implemented/…` → `notes/archived/…`）。没有代码、API 或目录数据改动，宿主仍内置 pi-ai 1.9.0。
- 35 项离线测试在 rc.2 宿主下全部通过；对真实 profile 的预检全部可服务。
- `engines.dsh` 保持 `^0.3.0-rc.1`，同时覆盖 rc.1 与 rc.2。

## DSH 0.2.2-rc.5 → 0.3.0-rc.1 适配

宿主适配器源码有实质改动，本次是把 `upstream/` 快照整体换到 0.3.0-rc.1，再重新叠加本插件自己的改动。

- 上游新增 `registry.ts`、`provider-row.ts`、`image-policy.ts`。**配置保存桥接必须保留**：实测 0.3.0-rc.1 的 `composeEntries` 仍取第一个同 id 行（内置适配器，空配置），而 Loader 用最后一行（本插件），两者不一致时保存仍会误报 override 冲突。桥接的 `entryListSchema` 已换成 0.3.0 的 `parseEntryYaml`，11 项保存测试全部恢复通过。
- 逐文件差异：`stream.ts` 154 行、`catalog.ts` 183 行、`config.ts` 114 行、`index.ts` 113 行、`context.ts` 113 行、`adapter.ts` 80 行改动；`auth.ts`、`login.ts`、`models.ts`、`provider.ts`、`types.ts` 未变。
- 插件自己的改动只有两处：catalog 的 Anthropic 线程强制关闭，以及 provider-data 快照。
- 35 项离线测试全部通过。测试侧跟随了两处 API 变更：`applyEntryPatches` 返回 `{ data, index }`、`EntryGroup.update` 直接接收条目列表。
- 用真实 desktop profile 的 `cordis.patch.yml` 跑预检：5 条路由全部 `catalogError: null`、`modelErrors: []`。
- 未做真实网络调用：0.3.0-rc.1 下没有对任何供应商发起请求，真实回归证据仍是 0.1.4 时 Windows 上那一轮。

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
- 隔离 SDK 的 Gemini 工具签名修复依赖钉住的 1.12.0 源码布局；构建门禁与离线测试会立即暴露布局变化，若升级 SDK 需重新核对并重放补丁。
