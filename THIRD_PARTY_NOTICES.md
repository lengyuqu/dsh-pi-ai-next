# Third-party notices

This community overlay derives its adapter source from DeepSeek Harness,
`@deepseek-ai/dsh-llm-pi-ai@0.3.0-rc.1`, whose installed manifest declares MIT.
Upstream: https://github.com/deepseek-ai/deepseek-harness
Upstream license: https://github.com/deepseek-ai/deepseek-harness/blob/main/LICENSE
Copyright (c) 2026 DeepSeek. Existing source comments are retained.

Up to 0.2.0 this package also carried a scoped configuration-save bridge adapted
from `@deepseek-ai/dsh-config-editor@0.2.2-rc.5`; 0.3.0-rc.1 fixed that save path
upstream, so the bridge is removed and no config-editor source remains.
`yaml` (ISC) and `js-yaml` (MIT) remain external dependencies with their own notices.

Overlay modifications: Copyright (c) 2026 lengyuqu, also MIT licensed.
The upstream source snapshot and package metadata are preserved in upstream/.
This is a derivative adapter, not an independent rewrite or an official DeepSeek release.

The pi-ai SDK remains an external dependency, not bundled into the adapter JS.
`@earendil-works/pi-ai@1.10.0` is MIT licensed; author Mario Zechner.
Upstream: https://github.com/earendil-works/pi
Its dependencies retain their respective distributed licenses.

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