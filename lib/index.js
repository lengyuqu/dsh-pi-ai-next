// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.12.0";
export const adapterSha256 = "7d3cecae1fe7446849866c3a1d0038f09b560500f19b897296f52908feb1252a";
export const pluginVersion = "0.5.0";
export const providerRowSha256 = "5528d933e8670fab8879fdf8255e26291f87b80a1fd98d483469c3c35a464e07";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; bundle ' + pluginVersion + '; Anthropic message threads disabled');
}
