# Upstream provenance

This project is a derivative of **DeepSeek Harness**'s built-in
`@deepseek-ai/dsh-llm-pi-ai` adapter, **0.3.0-rc.3**.

- Project: https://github.com/deepseek-ai/deepseek-harness
- Package source directory: `packages/llm/llm-pi-ai`
- Snapshot source: the `src/` directory and package manifest distributed inside
  the macOS desktop application for that version. No credentials or profile files
  were part of the adapter snapshot.
- The installed package declares the MIT license. The upstream repository LICENSE
  was also checked and states `Copyright (c) 2026 DeepSeek` under MIT.
- An exact upstream Git commit was not included with this extracted package;
  this repository does not assert that the snapshot matches a particular Git tag.
  `upstream/SHA256SUMS` records the extracted files instead.
- `upstream/src/` and `upstream/package.json` are preserved unchanged. Compare
  them to `src/` to inspect the overlay's source changes. Tests, build tooling,
  SDK aliasing, packaging, and the bundle declaration are maintained separately.

The SDK itself is not copied into this repository. It is consumed as
`pi-ai-sdk-next`, an npm alias for `@earendil-works/pi-ai@1.10.0`, from
https://github.com/earendil-works/pi under its own MIT license.

`provider-data.generated.ts` records endpoint and auth metadata from the
installed SDK's `providers/all` export. Upstream generates it with
`scripts/gen-provider-data.ts`, which the published package does not ship, so
this repository reviews the upstream-generated table by hand on each SDK
upgrade. The `google-ai-ultra` key is recorded without a `builtinProviders()`
entry because pi-ai expects each application to register its own Google OAuth
client.

This is not an official DeepSeek or pi-ai release. See LICENSE and
THIRD_PARTY_NOTICES.md for redistribution notices.