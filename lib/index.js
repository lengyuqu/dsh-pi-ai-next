// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.7.0";
export const adapterSha256 = "9cf44f05a5d3379b267b35fd71f5bb67a2cdd51ea22554e0c0e715f87ba07fa8";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; Anthropic message threads disabled');
}
