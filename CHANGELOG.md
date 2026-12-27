# Changelog

## 0.5.0 — 2026-12-27

Adapt the overlay to DSH 0.4.0-rc.1 and move the isolated SDK to pi-ai 1.12.0. The host's built-in pi-ai 1.11.0 stays untouched.

- **Rebase onto DSH 0.4.0-rc.1.** Refresh `upstream/` to the 19 adapter sources and manifest shipped in 0.4.0-rc.1. Twelve files differ from rc.4; most of the delta compresses long comments into README references. Behaviour changes adopted with the new baseline: Google compat gains `thinkingConfig` and `requiresToolCallId`, request images default each unspecified dimension to 2000px, and `schema_enforcement_failed` classifies as `SERVER` with no HTTP status.
- **Support range is now `>=0.4.0-rc.1 <0.5.0-0`.** The overlay is rebased onto the 0.4 host adapter and intentionally excludes 0.3.x and 0.5.x. Cordis peers follow the host: `cordis` `~4.3.0`, `cordis-plugin-loader` / `cordis-plugin-include` `~1.3.0`, `schemastery` `~3.21.0`; every `@deepseek-ai/dsh-*` peer moves to `0.4.0-rc.1`. `engines.node` remains `>=24.22.3`.
- **Isolated SDK 1.10.0 → 1.12.0.** The npm alias and dev dependency are pinned to `@earendil-works/pi-ai@1.12.0`. pi-ai 1.11.0 removes 57 chat model entries, lowers capacities for 30 models and drops one reasoning level on two models; 1.12.0 is mostly preferred-provider ordering and OAuth details. Exhaustive compat gates and the offline catalog/stream tests pass against 1.12.0.
- **Carry DSH's Gemini tool-signature patch.** DSH 0.4 patches its built-in pi-ai 1.11.0 so `tool_calls[].extra_content.google.thought_signature` enters replay state and is sent back on the next turn. The isolated npm alias does not inherit package-manager patches, so `src/pi-ai-gemini-patch.ts` installs a narrow ESM load hook for the alias's `openai-completions` module before it is lazily loaded. The hook leaves an SDK that already has the fix untouched, and fails loud if the pinned source layout is unrecognized.
- **Keep every existing overlay change.** Anthropic still forces full-history requests and builds through `anthropicMessagesStreams()` for `claudeCodeToolNames`; the ConfigEditor save bridge is retained because 0.4.0-rc.1 still reproduces the Host's override error on duplicate `llm-pi-ai` rows; the read-only update tool and the numeric ACTIVE-state check in the registry are unchanged.
- **Tests: 46 total, 3 new.** New regressions cover Google `thinkingConfig`/`requiresToolCallId` materialization, 2000px default image dimensions with catalog/profile overrides, and a loopback Gemini tool-call round trip that asserts the signature survives stream and replay. Version/range assertions move to 0.5.0, SDK 1.12.0, host SDK 1.11.0 and DSH 0.4.x. Build, typecheck and all 46 tests pass on Windows DSH 0.4.0-rc.1; `scripts/preflight.mjs` reports all 3 configured routes serviceable.

## 0.4.0 — 2026-12-18

Declare the whole 0.3 line as supported and adopt pi-ai 1.10's Anthropic tool naming.

- **Support range is now `>=0.3.0-rc.1 <0.4.0-0`**, stated as a range rather than a caret so the 0.4.0 boundary is explicit instead of implied. Verified with the Host's own semver: every 0.3.x release including 0.3.0-rc.4 is accepted, and 0.4.0 with all its prereleases is refused. 0.2.x stays outside on purpose — it ships a different host adapter API (no `registry.ts`, `provider-row.ts` or `image-policy.ts`), so declaring it would install a bundle that cannot load.
- **Adopt `claudeCodeToolNames`.** pi-ai 1.10 sends Anthropic tools under Claude Code's names on an OAuth token (`sk-ant-oat`), and maps calls back, which is what Claude Pro/Max expects. The option is Anthropic-only and `streamSimple` does not accept it, so the Anthropic entry of the protocol table is now built through `anthropicMessagesStreams()` — the one entry point that applies settings to every request — instead of the plain lazy api. Behaviour is unchanged for api-key routes, where pi-ai leaves the feature off.
- Refresh `upstream/` to the 0.3.0-rc.4 snapshot and raise every `@deepseek-ai/dsh-*` peer to 0.3.0-rc.4. The rc.4 host adapter sources are byte-identical to rc.3 and Cordis stays 4.2.1, so no adapter code changed for that part.
- pi-ai has no newer release than 1.10.0, so the isolated SDK is unchanged.
- 2 new offline tests (43 total): the support range is asserted against the Host's semver including the 0.4.0 boundary, and the built bundle is checked to route Anthropic through the settings-capable factory.

## 0.3.5 — 2026-12-17

Add a read-only update check.

The Host's `pluginManager.listVersions()` cannot help here: it refuses Git-installed packages outright (`"<name> is installed from Git, which lists no versions"`), and this bundle is installed from a pinned GitHub commit. Detection therefore reads the repository's newest published release and compares it with the version this copy runs.

- New `pi_ai_next_update_check` tool. It reports the running version, the newest release, and whether an upgrade exists, plus the release page. It never downloads or installs anything.
- Release lookup is bounded: 10 s timeout, `redirect: 'error'`, a 256 KiB body cap, and a pinned `api.github.com` URL. Every failure becomes a reported `error` rather than a thrown exception, so a model asking during an offline session still gets a usable answer.
- SemVer comparison handles prereleases and build metadata, so `0.3.4-rc.2` correctly ranks below `0.3.4`.
- The bundle version reaches runtime code through an esbuild `define`, so the tool reports the version it was built from rather than reading a file at call time.
- 6 new offline tests (41 total) cover parsing, precedence, the release payload, missing releases, and transport failures. The release endpoint is a loopback fixture; no test contacts GitHub.

## 0.3.4 — 2026-12-17

Adapt to DSH 0.3.0-rc.3.

The rc.3 host adapter sources are **byte-identical** to rc.2 — all 19 files match, and the host still ships pi-ai 1.9.0. What did change is the Cordis runtime the profile resolves: `cordis` 4.2.0 → **4.2.1**, `cordis-plugin-loader` 1.2.0 → **1.2.1**, and `cordis-plugin-include` 1.2.0 → **1.2.1**.

- Raise every `@deepseek-ai/dsh-*` peer to `0.3.0-rc.3`.
- Fix a stale requirement: `@deepseek-ai/cordis-plugin-include` was declared `~1.1.0` while the host has shipped 1.2.x since rc.2. It is now `~1.2.1`, and `@deepseek-ai/cordis` / `@deepseek-ai/cordis-plugin-loader` follow to `~4.2.1` / `~1.2.1`.
- Refresh `upstream/` to the 0.3.0-rc.3 snapshot and its `SHA256SUMS`.
- `engines.dsh` stays `^0.3.0-rc.1`, which covers rc.1, rc.2 and rc.3.
- No adapter code changed, so the built bundle hashes are identical to 0.3.3. 35 offline tests pass against the rc.3 host, including the 11 configuration-save tests, and preflight reports every configured route as serviceable.

## 0.3.3 — 2026-12-14

Adapt to DSH 0.3.0-rc.2.

The 0.3.0-rc.2 host adapter differs from 0.3.0-rc.1 in exactly one line, and it is a documentation link (`notes/implemented/…` → `notes/archived/…` in `catalog.ts`). No code, API, or catalog data changed, and the host still ships pi-ai 1.9.0, so the runtime behaviour is identical.

- Refresh `upstream/` to the 0.3.0-rc.2 snapshot and its `SHA256SUMS`.
- Raise every `@deepseek-ai/dsh-*` peer to `0.3.0-rc.2`. `engines.dsh` stays `^0.3.0-rc.1`, which already covers rc.2 and keeps rc.1 installs working.
- 35 offline tests pass against the rc.2 host, and preflight reports every configured route of a real profile as serviceable.

## 0.3.2 — 2026-12-14

Fix the configuration-save bridge on DSH 0.3.0-rc.1, which failed with `cannot get property "root" without inject`.

Cordis 4.2 exposes the root context under the `Context.root` **symbol**, not a `root` property, and its Context is a Proxy that throws on a service property it was not given. The bridge read `ctx.root` in three places, so every save through it failed before writing.

- Read the root as `ctx[Context.root]`, matching what 0.3.0-rc.1's own ConfigEditor does.
- The bridge test fixture now mirrors the Proxy: a `root` property access throws. Reverting the fix fails 8 tests, so the regression cannot come back silently.

## 0.3.1 — 2026-12-14

Fix the configuration-save regression in 0.3.0. That release removed `config-editor-compat.ts` on the assumption that DSH 0.3.0-rc.1 had fixed the duplicate-row save path; it had not, so saving model settings failed with `Configuration for "llm-pi-ai" is overridden by a home patch or command-line overlay`.

- Restore the bridge and its 11 regression tests. The Host's `inherited()` resolves the first row for an id through `composeEntries` (the built-in adapter, with no providers), while the Loader runs the last row (this plugin, with every configured route); the bridge keeps the save path consistent with what actually runs.
- Replace the removed `entryListSchema` with 0.3.0's `parseEntryYaml`, which is its public replacement and still reports positions for a malformed write.
- Test-side follow-ups for 0.3.0: `readProfilePatches` needs `overlayPaths`, command-line overlays load from file paths rather than inline objects, and the fixture redirects the ConfigEditor's internal reconcile to its own.
- 35 offline tests pass (24 adapter tests plus 11 save tests).

## 0.3.0 — 2026-12-14

Adapt the overlay to DeepSeek Harness 0.3.0-rc.1 and move the isolated SDK to pi-ai 1.10.0. The host's built-in SDK 1.9.0 is still untouched.

The host adapter changed enough that this is a source rebase, not a version bump: `upstream/` is now the 0.3.0-rc.1 snapshot and `src/` re-applies this overlay's two deliberate changes on top of it.

- **Rebase onto the 0.3.0-rc.1 adapter.** Three new upstream modules are adopted: `registry.ts` (the `piAiProviders` service), `provider-row.ts` (a standalone `llm-pi-ai/provider` row so a composition layer can add one route without restating the whole `providers` dict), and `image-policy.ts` (per-model image resize budgets). The overlay now builds and exports both entries: `lib/index.js` and `lib/provider-row.js`.
- **Keep `config-editor-compat.ts`.** An earlier draft dropped it on the assumption that 0.3.0-rc.1 fixed the duplicate-row save path. It did not: the `findLast()` call only reads an override, and `replaceConfig`'s layer check is unchanged. The Host's `inherited()` still resolves the *first* row for an id (the built-in adapter, empty config) through `composeEntries`, while the Loader runs the *last* (this plugin, with every configured route), so saving still fails with `Configuration for "llm-pi-ai" is overridden by a home patch or command-line overlay`. The bridge stays; its `entryListSchema` is replaced by 0.3.0's `parseEntryYaml`, and all 11 save tests pass again.
- **Keep full-history Anthropic replay.** pi-ai 1.8.0 turned server-side message threads on for `api.anthropic.com`, and 0.3.0-rc.1 makes `supportsMessageThreads` configurable. This overlay still forces it off for every Anthropic route and does not offer the switch, so a catalog entry or profile cannot opt back into sending only the messages after the last reply.
- **Follow the `INVALID_TOOL_ARGUMENTS` split.** Invalid completed tool arguments no longer fail as `MALFORMED_RESPONSE`; the offline test asserts the new code.
- **Follow the 0.3 patch API.** `applyEntryPatches` now returns `{ data, index }` and `EntryGroup.update` takes the entry list, so the Host-composition test drives those signatures.
- **Cordis 4.2.** `FiberState` is no longer exported; the registry compares `fiber.state` against `2` (ACTIVE), as the Host's own build does.
- SDK 1.10.0 adds `AnthropicMessagesSettings.claudeCodeToolNames` and `anthropicMessagesStreams()`; no request defaults changed between 1.9.1 and 1.10.0.
- Version and requirements: `0.3.0`, `engines.dsh: "^0.3.0-rc.1"`, `engines.node: ">=24.22.3"` (0.2.3-alpha.1 raised the Node floor), and every `@deepseek-ai/dsh-*` peer to `0.3.0-rc.1`.
- 24 offline tests pass; `scripts/preflight.mjs` reports all 5 routes of a real desktop profile as serviceable.

## 0.2.0 — 2026-12-11

Upgrade the isolated SDK from pi-ai 1.7.0 to 1.9.1 and prepare the package for the Open Plugin Market. The host's built-in SDK 1.3.0 is still untouched.

- Move `pi-ai-sdk-next` and the dev dependency to `@earendil-works/pi-ai@1.9.1`; `scripts/build.mjs` now refuses any other version.
- Fix a real replay defect inherited from 1.7.0: OpenRouter-style `reasoning_details` deltas that carry only a signature were dropped. pi-ai 1.9.1 parses them as `text: ""` and merges them into the same entry, so signed thinking replay keeps its signature. Verified against both SDKs and covered by a new offline test.
- Record the new `google-ai-ultra` catalog endpoint in `provider-data.generated.ts`. That key has no `builtinProviders()` entry because pi-ai expects each application to register its own Google OAuth client, so this overlay only supplies the endpoint for a hand-declared route.
- Refuse `google-interactions` as a configured override: it is one of the protocols the narrow `PROTOCOLS` table deliberately omits. Catalog routes that name it still reach it through their own provider.
- Add 2 offline regressions for the above (33 tests total) and update the SDK version assertions, typecheck message and preflight summary to 1.9.1.
- Market readiness: add `icon.svg`, `author`, `./icon` and `./locale/*.json` exports, and `meta.title`/`meta.description` for all eight locales so the market can render a localized title, description and logo from the published package.
- Refresh the model-count note: 1.7.0 shipped 1701 built-in models, 1.9.1 ships 1699.

## 0.1.4 — 2026-12-01

Windows support and live regression evidence. No runtime adapter change; Windows and macOS load the same `lib/adapter.js`.

- Test launcher no longer hardcodes the macOS app path: it resolves Electron from `DSH_ELECTRON`, then `DSH_NODE_EXECUTABLE`, then the per-platform default install location, and reports every path it tried.
- Fix a save-regression assertion that always failed on Windows: compare against `realpath(tmpdir())`, because `realpath` expands 8.3 short names (`ADMINI~1` → `Administrator`).
- Add `pnpm-workspace.yaml` pinning `autoInstallPeers: false` and `verifyDepsBeforeRun: false`. pnpm 11 otherwise runs an implicit install before `pnpm run <script>`, which rewrites `pnpm-lock.yaml` (flipping `autoInstallPeers` to true) and installs host peer packages into `node_modules`.
- Document the Windows `DSH_INSTALL_DIR` and Electron paths in the README.
- Record live end-to-end verification on Windows DSH 0.2.2-rc.5: preflight over 5 configured provider routes, plus real streaming calls covering text, multi-turn history, tool calling, reasoning, and system prompts.

## 0.1.3 — 2026-12-01

- Fix false home/command-line overlay errors when saving `llm-pi-ai` settings.
- Match Loader last-sibling selection in a scoped ConfigEditor instance bridge; preserve file locks, HMR serialization, validation, conflict detection and rollback.
- Write id-only configuration overrides so changes survive disabling this bundle.
- Restore original instance methods on disposal; leave unrelated settings untouched and reject unexpected duplicate-id layouts.
- Add 11 configuration-save regression checks (31 total offline tests).

## 0.1.2 — 2026-12-01

First public release.

- Publish source under MIT with preserved DeepSeek attribution and snapshot hashes.
- Add public installation, rollback and development instructions.
- Add public-index privacy checks and build/SDK-gate CI.
- Retain the tested 0.1.1 runtime behavior; no host profile or credentials are included.

## 0.1.1 — local validation

- Adapt DSH 0.2.2-rc.5's built-in adapter to pi-ai SDK 1.7.0.
- Isolate the SDK behind an npm alias.
- Fill new compat drift gates and update Qwen catalog metadata.
- Disable Anthropic server-side message threads to preserve full-history replay.
- Test Host entry selection, rollback and streaming behavior with 20 offline checks.
