# 验证范围

## 已验证环境

- macOS DSH desktop **0.2.2-rc.5**，内置 pi-ai SDK 1.3.0。
- 适配后 SDK：`pi-ai-sdk-next` → `npm:@earendil-works/pi-ai@1.7.0`。
- 运行时兼容修正在 0.1.1 验证；0.1.2 是首次公开发行，保留相同运行时源码并补充许可、公开文档与发布检查。

## 自动检查

- SDK catalog 与 exhaustive compat-gate 类型检查。
- 31 项离线测试：真实 Host patch/Loader 选择与回滚；SDK public imports；Completions 文本、推理、usage、工具调用；错误分类与单次请求；截断/空输出；取消与超时；Anthropic signed-thinking 回放及禁用 threads。
- 新增保存回归：先用原宿主 ConfigEditor 复现错误，再验证桥接保存、新建 id-only patch、禁用后读取、reset、schema 拒绝、真实 home/CLI 冲突拒绝、激活失败回滚、无关条目转发及卸载清理。
- 保存回归使用真实宿主 ConfigEditor/profile 组合/YAML/文件锁及临时磁盘；仅 reconcile 用 fixture 替代，不声称自动操作了实际浏览器设置页。
- `lib/adapter.js.map` 仅引用相对源码，内嵌源码与公开 `src/` 一致。
- SDK 运行时导入使用独立别名，宿主核心依赖保持共享。

## 宿主演练

在测试宿主中完成：启用后同一 `llm-pi-ai` 条目加载新模块；禁用恢复内置模块；再次启用成功。已对测试配置进行预检，模型参数和凭据存储无需迁移。

个人配置、模型选择、profile 清单和备份不随仓库或 Release 发布。

## 限制

- 未对所有供应商、OAuth 登录/刷新、Codex SSE/WebSocket 做真实网络回归。
- 离线测试只发往 loopback HTTP，不使用真实凭据，不代表供应商端到端认证。
- 桌面包不提供完整 DSH 类型声明，完整宿主源码类型检查不可用；类型检查仅覆盖 SDK catalog 和 exhaustive gates。
- 新 SDK 目录有模型增删，使用者需要预检自己的配置。
- 只支持声明的 DSH 版本；升级 DSH 前先禁用本插件。
