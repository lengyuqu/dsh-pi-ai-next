// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = "1.9.1";
export const adapterSha256 = "2b5bffb39b9788ba0443b0d56f635d3032b170f1cb66748da4b1f72b110e5419";
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; Anthropic message threads disabled');
}
