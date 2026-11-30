// Test process only: resolve DSH peers from the installed desktop runtime.
// The actual Host supplies its own profile-aware resolver; this is never shipped.
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.env.DSH_INSTALL_DIR) throw new Error('DSH_INSTALL_DIR is required');
const hostAnchor = pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, 'package.json')).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@deepseek-ai/')) {
      return next(specifier, { ...context, parentURL: hostAnchor });
    }
    return next(specifier, context);
  },
});
