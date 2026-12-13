// Fixture-only transport: retain the Host's real profile composition and disk I/O.
// The 0.3.0 ConfigEditor calls reconcileProfilePatches internally, and that path
// needs a booted root Include the fixture does not have, so it is redirected to the
// fixture's own reconcile. Composition and profile loading stay the Host's real code.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const host = await import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '../dsh-app-boot/lib/index.js')).href);
export const composeEntries = host.composeEntries;
export const loadProfileDirectory = host.loadProfileDirectory;
export const loadOptionalPatches = host.loadOptionalPatches;
export const readProfilePatches = host.readProfilePatches;
export const PROFILE_PATCH_FILENAME = host.PROFILE_PATCH_FILENAME;
/** Set by the test fixture before each call. */
export let fixtureRoot;
export function setFixtureRoot(root) { fixtureRoot = root; }
export async function reconcileProfilePatches(_ctx, patches, _binName, refresh) {
  if (fixtureRoot === undefined) throw new Error('fixture root is not set');
  return fixtureRoot.fixtureReconcile(patches, refresh);
}
