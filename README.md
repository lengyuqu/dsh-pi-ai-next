# dsh-pi-ai-next

[![Open Plugin Market](https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.org%2Fbadge%2Fdsh-pi-ai-next.json)](https://dshopen.org/zh/plugins/dsh-pi-ai-next/)

为 **DeepSeek Harness 0.4.x**（0.4.0-rc.1 起，0.5.0 以下）单独接入 **pi-ai SDK 1.12.0** 的社区适配插件。

> **非官方插件，基于 DSH 内置适配器派生，不是从零重写。** 已在 Windows 桌面的 DSH 0.4.0-rc.1 上完成构建、类型检查、46 项离线测试与真实 profile 预检（见 [VALIDATION.md](VALIDATION.md)）；macOS 与更早 DSH 版本的验证属于此前版本。其他 DSH 版本未验证。升级 DSH 前请先禁用本插件。

## 它解决什么问题

无需修改桌面应用安装包，将内置 pi-ai 1.11.0 升级为独立加载的 1.12.0，同时保留模型配置、凭据服务与 OAuth 存储。

- 用 `pi-ai-sdk-next` 依赖别名隔离 SDK，避免同名依赖提升干扰其他插件。
- 共享宿主的 DSH LLM/credentials 接口，不复制第二套核心服务。
- 保留 `llm-pi-ai` 行 ID 和设置命名空间。
- 0.3.0 引入并沿用至今的 `llm-pi-ai/provider` 行入口，组合层可以只加一条路由而不用重写整个 `providers` 字典。
- 禁用 bundle 即恢复内置适配器；已实际演练回滚。
- 其他插件直接导入内置 SDK 或自行创建的适配器**不在升级范围内**。

## 安装

### 从开放插件市场安装（推荐）

本插件已收录于 [DSH 开放插件市场](https://dshopen.org/zh/plugins/dsh-pi-ai-next/)。在 DSH 的设置 → 插件 → 市场中搜索 **dsh-pi-ai-next**，或直接打开上面的链接点击安装；安装后仍需按下面的第 3 步取消旧模块名条件。

市场条目按固定的 GitHub 提交收录，安装规格等价于：

```text
git+https://github.com/lengyuqu/dsh-pi-ai-next.git#<40 位提交>&path:/
```

### 手动安装

1. 确认 DSH 为 **0.4.x**（0.4.0-rc.1 及以后，0.5.0 以下），备份当前 profile 的配置。
2. 从 [Releases](https://github.com/lengyuqu/dsh-pi-ai-next/releases) 下载插件安装包，或在 DSH 插件管理器中使用以下地址安装。建议先安装但保持禁用：

   ```text
   https://github.com/lengyuqu/dsh-pi-ai-next/releases/download/v0.5.0/dsh-pi-ai-next-0.5.0.tgz
   ```

3. 检查 profile 的 `cordis.patch.yml`：如果 `llm-pi-ai` 行含有旧模块名的 `name` 条件，**只移除该条件，保留 id、config 和全部模型参数**。

   ```yaml
   # 原配置
   - id: llm-pi-ai
     name: '@deepseek-ai/dsh-llm-pi-ai'
     config:
       providers: {} # 示例；不要用空对象替换自己的配置

   # 改为
   - id: llm-pi-ai
     config:
       providers: {} # 保留原配置，不是重新填写
   ```

4. 启用 `dsh-pi-ai-next`，确认宿主插件清单里 `include:llm-pi-ai` 的实现为 `dsh-pi-ai-next` 且状态为 active，再测试自己的模型。

**为什么需要第 3 步？** DSH 非 insert patch 的 `name` 只是匹配条件，不能替换模块。本插件通过再次插入同一行 ID，让当前 Loader 选择最后一项。取消旧模块名条件后，用户配置才能同时匹配新旧适配器。该规则已使用宿主的实际 patch/Loader 实现进行测试。

## 回滚

在设置 → 插件中禁用 **bundle `dsh-pi-ai-next`**，即可恢复内置适配器及 SDK 1.11.0，确认后可卸载。不需要迁移模型和凭据。

若之后手动给用户 patch 加入了模块名条件，需要先取消该条件。不要随意恢复整个旧配置备份，以免覆盖后续新增的模型设置。

## 兼容性取舍

- 补齐 OpenAI Completions/Responses、Anthropic、Bedrock、Mistral、Google 新增 compat 类型的 exhaustive gates。
- 新字段保持由 SDK 目录管理（withhold），不扩大 DSH 配置表面。
- Anthropic 强制 `supportsMessageThreads: false`，保持 DSH 全历史回放，避免新版 threads 拒绝后重发改变请求语义。
- 同步 Qwen Token Plan 路线的目录端点与认证环境变量。
- 新版 SDK 目录有模型增删（1.10.0 → 1.12.0；其中 1.11.0 移除 57 个聊天模型、下调 30 个模型容量，并取消 2 个模型各一个推理档位）。启用前检查原模型 ID，旧 ID 不保证仍在目录中。
- Codex Responses 的上游 reasoning 默认值、输出上限、developer 指令布局等变化未单独回退；OAuth/SSE/WebSocket 仍需要使用者真实验证。

### 0.5.0：适配 DSH 0.4.0-rc.1 + 接入 Gemini 工具签名补丁

**把上游基线整体换到 DSH 0.4.0-rc.1，隔离 SDK 升到 pi-ai 1.12.0。** 支持范围改为 `>=0.4.0-rc.1 <0.5.0-0`；宿主内置的 pi-ai 1.11.0 保持不变。

- **重放 0.4 上游源码。** 19 个上游文件中 12 个有改动，多数是把长注释压缩为 README 引用；实际行为变化有三处：Google 兼容门新增 `thinkingConfig` 与 `requiresToolCallId`；请求图片在路由与目录都未指定宽高时默认 2000px；Claude 5.6+ 的 `schema_enforcement_failed` 归类为 `SERVER`。这些都已随上游基线带入。
- **跟随 Cordis 4.3 与依赖声明。** `cordis` 升到 `~4.3.0`，`cordis-plugin-loader` / `cordis-plugin-include` 升到 `~1.3.0`，`schemastery` 升到 `~3.21.0`，全部 `@deepseek-ai/dsh-*` peer 升到 `0.4.0-rc.1`；`engines.node` 仍为 `>=24.22.3`。
- **隔离 SDK 从 1.10.0 升到 1.12.0。** 1.11.0 目录变更较大（见上方兼容性取舍），1.12.0 主要是首选 provider 排序与 OAuth 细节，本插件依赖的公开导入、目录与 exhaustive gates 在 1.12.0 下类型检查与测试通过。
- **把 DSH 的 Gemini 工具签名补丁带到隔离 SDK。** 0.4.0-rc.1 给内置 pi-ai 1.11.0 打了补丁，让 OpenAI-compatible 流里的 `tool_calls[].extra_content.google.thought_signature` 进入回放状态并在下一轮带回。隔离 alias 从 npm 安装，拿不到宿主包补丁；本插件在 `openai-completions` 懒加载前安装一个只针对隔离 alias 的 ESM `load` 钩子，复现同样两处行为。若将来 SDK 已自带该修复则不改写，遇到未识别的源码布局则直接报错，不会静默退化。
- **保留既有插件行为。** Anthropic 仍强制全历史回放并通过 `anthropicMessagesStreams()` 接入 Claude Code 工具名；配置保存桥在 0.4.0-rc.1 上仍然必要（原版宿主依然报 override 冲突），11 项保存测试全部通过；只读更新检查工具 `pi_ai_next_update_check` 不变；registry 继续用 `fiber.state === 2` 判断 ACTIVE。
- **验证。** 构建与 46 项离线测试通过；新增 Google 兼容字段、图片尺寸默认 2000px 及路由/目录覆盖、Gemini 工具签名流式回放三项回归；真实 profile 的 3 条已配置路由预检全部可服务。DSH 0.4 支持的 Cordis 事件选项、`std:timer`、`ctx.agents.create()` 与 LLM 类型映射变更不在本插件使用面上，未触发其他迁移。

### 0.4.0：声明整个 0.3 线兼容 + 接入 Claude Code 工具名

**兼容范围改为 `>=0.3.0-rc.1 <0.4.0-0`**，用范围而不是 caret 写，让 0.4.0 的边界是明说的而非隐含的。用宿主自己的 semver 验证过：0.3.0-rc.1 到 0.3.x 全部接受，0.4.0 及其所有预发布全部拒绝。

**0.2.x 仍不在范围内**，这是有意的：0.2.x 的宿主适配器 API 与 0.3.x 不兼容（没有 `registry.ts`、`provider-row.ts`、`image-policy.ts`），声明支持只会让用户装上一个加载不起来的包。

**接入 pi-ai 1.10 的 `claudeCodeToolNames`**：OAuth 令牌（`sk-ant-oat`）下按 Claude Code 的规范工具名发送、并把调用映射回来，这正是 Claude Pro/Max 期望的。该选项是 Anthropic 专属且 `streamSimple` 不接受，所以协议表里的 Anthropic 项改为通过 `anthropicMessagesStreams()` 构建——它是唯一能把设置应用到每次请求的入口。api-key 路由行为不变（pi-ai 对非 OAuth 本就关闭该特性）。

rc.4 的宿主适配器源码与 rc.3 逐字节相同，Cordis 仍是 4.2.1，这部分没有适配器代码改动。pi-ai 无新版本，隔离 SDK 不变。

### 0.3.5：新增自动检测更新

宿主自带的 `pluginManager.listVersions()` 对 Git 安装的包直接拒绝（`"${name} is installed from Git, which lists no versions"`），而本插件正是固定提交安装，所以不能依赖它。改为读取仓库最新 Release 并与当前版本比较。

- 新增 `pi_ai_next_update_check` 工具：报告当前版本、最新版本、是否有更新，以及 Release 页面。**只读**，不下载也不安装。
- 请求有边界：10 秒超时、禁止重定向、响应体上限 256 KiB、固定 `api.github.com` 地址。任何失败都转成可读的 `error` 字段而不是抛异常，离线时也能给出可用回答。
- SemVer 比较支持预发布与 build 元数据，`0.3.4-rc.2` 正确排在 `0.3.4` 之前。
- 版本号通过 esbuild `define` 注入运行时，工具报告的是构建时的版本，而不是调用时读文件。
- 新增 6 项离线测试（共 41 项），Release 接口用 loopback fixture，测试不访问 GitHub。

### 0.3.4：适配 DSH 0.3.0-rc.3

rc.3 的宿主适配器源码与 rc.2 **逐字节相同**（19 个文件全一致），宿主仍内置 pi-ai 1.9.0。真正变化的是 profile 解析到的 Cordis 运行时：`cordis` 4.2.0 → **4.2.1**，`cordis-plugin-loader` 1.2.0 → **1.2.1**，`cordis-plugin-include` 1.2.0 → **1.2.1**。

本版顺带修了一个过时声明：`@deepseek-ai/cordis-plugin-include` 一直写 `~1.1.0`，而宿主从 rc.2 起就是 1.2.x，现已改为 `~1.2.1`。适配器代码无改动，构建产物哈希与 0.3.3 相同。

### 0.3.3：适配 DSH 0.3.0-rc.2

rc.2 的宿主适配器相对 rc.1 只有一行文档链接变化（`catalog.ts` 里 `notes/implemented/…` → `notes/archived/…`），没有代码、API 或目录数据改动，宿主仍内置 pi-ai 1.9.0，运行时行为完全一致。本版刷新 `upstream/` 快照、把 peer 依赖抬到 rc.2，`engines.dsh` 仍保持 `^0.3.0-rc.1` 以同时覆盖两个 rc。

### 0.3.0：适配 DSH 0.3.0-rc.1

宿主适配器本身改了很多，所以这次是把上游基线整体换到 0.3.0-rc.1，再把本插件自己的两处改动重新叠上去，不是简单改版本号。

- 采用上游三个新模块：`registry.ts`（`piAiProviders` 服务）、`provider-row.ts`（独立的 `llm-pi-ai/provider` 行，组合层可以只加一条路由）、`image-policy.ts`（按模型的图片预算）。插件现在同时导出 `lib/index.js` 与 `lib/provider-row.js`。
- 保留 `config-editor-compat.ts`。我原本以为 0.3.0-rc.1 用 `findLast()` 修好了重复行保存，实测并非如此：那个 `findLast` 只用于读取 override，`replaceConfig` 的写入层判断没变。宿主 `inherited()` 仍用 `composeEntries` 取**第一行**（内置适配器、配置为空），而 Loader 跑的是**最后一行**（本插件、含全部路由），两者不一致就会误报 `Configuration for "llm-pi-ai" is overridden by a home patch or command-line overlay`。桥接必须保留，并把它的 `entryListSchema` 换成 0.3.0 的 `parseEntryYaml`。
- 继续强制 Anthropic 全历史回放。pi-ai 1.8.0 起 `api.anthropic.com` 默认启用服务端线程，0.3.0-rc.1 又把 `supportsMessageThreads` 变成可配置；本插件仍然对所有 Anthropic 路由强制关闭，且不提供这个开关。
- 工具参数错误码跟随上游：无效的完整工具参数现在报 `INVALID_TOOL_ARGUMENTS`，不再是 `MALFORMED_RESPONSE`。
- 跟随 0.3 的 patch API：`applyEntryPatches` 返回 `{ data, index }`，`EntryGroup.update` 直接接收条目列表。
- Cordis 4.2 不再导出 `FiberState`，registry 改为与 `2`（ACTIVE）比较，和宿主自己的构建产物一致。
- 版本与要求：`0.3.0`、`engines.dsh: "^0.3.0-rc.1"`、`engines.node: ">=24.22.3"`（0.2.3-alpha.1 抬高了 Node 下限），所有 `@deepseek-ai/dsh-*` peer 升到 `0.3.0-rc.1`。
- 35 项离线测试全部通过；`scripts/preflight.mjs` 对真实 profile 的 5 条路由全部可服务。

### 0.2.0：SDK 升级到 1.9.1

- 独立 SDK 由 1.7.0 升到 1.9.1；宿主内置的 1.3.0 仍不动。
- 修复上游在 1.7.0 丢弃「只带签名」的 `reasoning_details` 增量的问题：1.9.1 会把该增量按 `text: ""` 解析并合并进同一条目，OpenRouter 一类上游的签名思考回放不再丢签名。
- 目录新增 `google-ai-ultra` 端点记录与 `google-interactions` 协议。该协议需要应用自备 Google OAuth 客户端，本插件的配置形态无法表达，因此只让目录路由走它，手写路由仍按 4 个协议白名单拒绝。
- 补齐 1.10 的 catalog/兼容类型检查，35 项离线测试全部通过。

### 配置保存兼容修复（0.1.3）

DSH 0.2.2-rc.5 的 Loader 对重复行 ID 采用最后一项，但 ConfigEditor 原保存器检查第一项，导致早期版本在模型设置保存时误报 `Configuration for "llm-pi-ai" is overridden by a home patch or command-line overlay`。

0.1.3 给当前 ConfigEditor **实例**安装可撤销的窄范围兼容桥接：只处理本插件替换的 `llm-pi-ai` 槽位，统一读写的行选择规则，并把配置保存为 id-only patch，保证禁用后原适配器仍可读取。保留宿主的文件锁、HMR 串行化、schema 校验、真实 home/CLI 冲突检测及写入失败回滚。其他设置沿用宿主原方法，卸载恢复原实例方法；不改安装包或全局原型。未知重复行拓扑会拒绝写入。

本插件声明兼容 **`>=0.4.0-rc.1 <0.5.0-0`**，即 0.4 线（从当前 rc 起）而排除 0.5.0。不提供绕过版本校验的默认开关。

## 开发与测试

需要 Node >=24.22.3（与 DSH 0.4 一致）与 pnpm 11.28.5；本机验证使用 Node 26.15.3 与 DSH 自带的 Node 24.22.3。仓库的 `pnpm-workspace.yaml` 已固定 `autoInstallPeers: false` 与 `verifyDepsBeforeRun: false`，因此下面的命令在 macOS、Linux、Windows 上都不会改写 `pnpm-lock.yaml`：

```sh
pnpm install --frozen-lockfile --ignore-scripts --config.auto-install-peers=false
pnpm run build
pnpm run typecheck
```

`typecheck` 检查 SDK catalog 与 exhaustive compat gates。桌面应用没有分发完整 DSH 类型声明，因此这不是完整宿主源码类型检查。

宿主集成测试需安装相应 DSH 桌面应用，并设置 `DSH_INSTALL_DIR`。在 DSH 内执行时通常已提供此环境变量；在普通终端可显式设置：

```sh
# macOS
export DSH_INSTALL_DIR='/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh'
# Windows (Git Bash)
export DSH_INSTALL_DIR="$LOCALAPPDATA/Programs/DeepSeek Harness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh"
pnpm test
```

测试启动器按以下顺序定位桌面应用 Electron：`DSH_ELECTRON` → `DSH_NODE_EXECUTABLE` → 各平台默认安装位置（macOS 的 `/Applications`、Windows 的 `%LOCALAPPDATA%\Programs\DeepSeek Harness`）。46 项离线测试覆盖文本/推理、工具调用、usage、错误分类、取消与超时、Anthropic 签名回放、Gemini 工具签名流式回放、Google 兼容字段、图片预算默认值、更新检测，以及宿主行选择、配置保存和回滚。保存测试使用真实宿主 ConfigEditor、profile/YAML/文件锁与临时目录，仅以 fixture 替代运行中 Loader 的 reconcile；不访问个人配置。流协议测试只使用 loopback HTTP 和假凭据，不请求真实供应商。

可选配置预检需要额外设置 `DSH_PROFILE_DIR` 为自己的 profile 目录：

```sh
# macOS
ELECTRON_RUN_AS_NODE=1 '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness' \
  --expose-internals --import ./test/host-resolution.mjs scripts/preflight.mjs
# Windows (Git Bash)
ELECTRON_RUN_AS_NODE=1 "$LOCALAPPDATA/Programs/DeepSeek Harness/DeepSeek Harness.exe" \
  --expose-internals --import ./test/host-resolution.mjs scripts/preflight.mjs
```

预检只读配置、不读取凭据文件，也不向供应商发请求，但可能输出 provider/model 标识和配置错误；分享输出前应自行脱敏。没有单独的用户 `llm-pi-ai` patch 时，脚本会拒绝并要求人工检查。

```sh
# 打包；产物位于 artifacts/
pnpm --config.ignore-scripts=true pack --pack-destination artifacts
```

## 源码与许可

- `src/`：从 DSH 适配器派生的源码。
- `upstream/src/` 和 `upstream/package.json`：未修改的上游源代码快照与版本出处。
- `lib/`：预构建产物；SDK 保持外部依赖，所有运行时 SDK 导入均重定向到独立别名。
- `test/`、`scripts/`：离线测试、构建与预检工具。
- `backups/`、`node_modules/`、本机配置与旧试装产物不纳入 Git 或 Release。

采用 [MIT License](LICENSE)。上游来自 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，版权声明保留；[pi-ai](https://github.com/earendil-works/pi) 也是 MIT 许可。详见 [第三方声明](THIRD_PARTY_NOTICES.md) 与 [验证范围](VALIDATION.md)。

## 分发方式

本项目**不发布到 npm**，安装包只通过 GitHub Releases 提供，市场收录也使用固定的 Git 提交。这是有意的选择，不是尚未完成的工作：

- 宿主适配器的行为取决于 DSH 版本，一个 `latest` 标签会让用户在不知情的情况下跨版本升级。固定提交让每次升级都对应一个经过验证的 DSH 版本组合。
- 宿主的 `pluginManager.listVersions()` 对 Git 安装的包直接拒绝，因此本插件自带 `pi_ai_next_update_check` 工具查询 Release；这套检测与 Git 分发是一致的设计。
- `package.json` 的 `private: true` 与此一致：它防止误发布，同时不限制 GitHub 源码开放。

升级方式：从 [Releases](https://github.com/lengyuqu/dsh-pi-ai-next/releases) 下载新版本 tgz，或在 DSH 插件管理器里按新版本的固定提交地址安装。
