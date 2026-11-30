// Fixture-only transport: retain the Host's real profile composition and disk I/O.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const host = await import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '../dsh-app-boot/lib/index.js')).href);
export const composeEntries = host.composeEntries;
export const loadProfileDirectory = host.loadProfileDirectory;
export const readProfilePatches = host.readProfilePatches;
export async function reconcileProfilePatches(root, patches, binName, refresh) {
  return root.fixtureReconcile(patches, refresh);
}
