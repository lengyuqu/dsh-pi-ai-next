// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.10.0";
export const adapterSha256 = "ddf657363d0ddc47fd2872b655d7f095050c921b5cf2fb6493b68a516288bd75";
export const pluginVersion = "0.4.0";
export const providerRowSha256 = "ac8ae15e0d356e95c1c804a780da41727b1224b0a211c949b2c0cefcaf2e9c02";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; bundle ' + pluginVersion + '; Anthropic message threads disabled');
}
