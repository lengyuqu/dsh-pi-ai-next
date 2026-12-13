// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.10.0";
export const adapterSha256 = "646122fc42a1fcc943ee0bb6c0350ccb5b8adcaafc65e04b68f2cb9f61c04b41";
export const providerRowSha256 = "09533f190ff7d8cf0c029cb59d7d193c9c893dbdf2e982a262431c166f457e9a";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; Anthropic message threads disabled');
}
