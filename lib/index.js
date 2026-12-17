// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.10.0";
export const adapterSha256 = "78bb9e4b3b916c181aa48395e91d48ce74e9747689bec330840349a3b7d9421c";
export const pluginVersion = "0.3.5";
export const providerRowSha256 = "09533f190ff7d8cf0c029cb59d7d193c9c893dbdf2e982a262431c166f457e9a";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; bundle ' + pluginVersion + '; Anthropic message threads disabled');
}
