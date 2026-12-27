# Third-party notices

This community overlay derives its adapter source from DeepSeek Harness,
`@deepseek-ai/dsh-llm-pi-ai@0.4.0-rc.1`, whose installed manifest declares MIT.
Upstream: https://github.com/deepseek-ai/deepseek-harness
Upstream license: https://github.com/deepseek-ai/deepseek-harness/blob/main/LICENSE
Copyright (c) 2026 DeepSeek. Existing source comments are retained.

The scoped configuration-save bridge also adapts the transaction logic of
`@deepseek-ai/dsh-config-editor@0.4.0-rc.1` (MIT, Copyright (c) 2026 DeepSeek).
0.3.0-rc.1 and 0.4.0-rc.1 did not fix the duplicate-row save path: `composeEntries` still
resolves the first row for an id while the Loader runs the last, so the bridge
remains necessary.
`yaml` (ISC) and `js-yaml` (MIT) remain external dependencies with their own notices.

Overlay modifications: Copyright (c) 2026 lengyuqu, also MIT licensed.
The upstream source snapshot and package metadata are preserved in upstream/.
This is a derivative adapter, not an independent rewrite or an official DeepSeek release.

The pi-ai SDK remains an external dependency, not bundled into the adapter JS.
`@earendil-works/pi-ai@1.12.0` is MIT licensed; author Mario Zechner.
Upstream: https://github.com/earendil-works/pi
Its dependencies retain their respective distributed licenses.

`src/pi-ai-gemini-patch.ts` reproduces the Gemini tool-call thought-signature
behavior of the `@earendil-works/pi-ai@1.11.0` package patch shipped with
DeepSeek Harness 0.4.0-rc.1 (MIT, Copyright (c) 2026 DeepSeek).

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
