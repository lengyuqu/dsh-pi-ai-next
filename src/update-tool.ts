/**
 * The `pi_ai_next_update_check` tool: compare this bundle with its newest release.
 *
 * The tool is registered on the Host tool registry for the lifetime of the adapter
 * row, so it disappears when the bundle is disabled. It only reads: no download, no
 * install, no profile write.
 *
 * @module dsh-pi-ai-next/update-tool
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'

import { checkForUpdate, RELEASE_REPOSITORY } from './update-check.ts'
import type { UpdateCheckResult } from './update-check.ts'

/** Host service that owns the tool registry. */
const TOOLS_SERVICE = 'tools'

/**
 * Version this bundle runs, substituted at build time by `scripts/build.mjs`
 * from `package.json`. Declared here so this file reads as ordinary TypeScript.
 */
declare const __DSH_PI_AI_NEXT_VERSION__: string

/** Version this bundle runs, as the build substituted it. */
export const BUNDLE_VERSION: string = __DSH_PI_AI_NEXT_VERSION__

/** Tool name as the model sees it. */
export const UPDATE_TOOL_NAME = 'pi_ai_next_update_check'

/**
 * Render one check result as the text the model receives.
 * @param result - outcome of the check.
 * @returns a short report naming the versions and the next step.
 */
export function formatUpdateReport(result: UpdateCheckResult): string {
  if (result.error !== undefined) {
    return `Could not check for updates: ${result.error}. The installed bundle is ${result.current}; `
      + `compare it with https://github.com/${RELEASE_REPOSITORY}/releases manually.`
  }
  if (result.latest === undefined) {
    return `No release is published for ${RELEASE_REPOSITORY} yet. The installed bundle is ${result.current}.`
  }
  if (!result.updateAvailable) {
    return `The installed bundle ${result.current} is the newest release (${result.latest}).`
  }
  return `Update available: ${result.current} -> ${result.latest}. `
    + `Release notes: ${result.releaseUrl ?? `https://github.com/${RELEASE_REPOSITORY}/releases`}. `
    + `Upgrading installs a new bundle and needs a DSH restart; `
    + `use the Open Plugin Market or reinstall from that release's pinned commit.`
}

/**
 * Register the update-check tool for as long as the calling plugin runs.
 * @param ctx - the adapter row's context; the registration is scoped to it.
 * @param currentVersion - version this bundle runs.
 */
export function registerUpdateTool(ctx: Context, currentVersion: string): void {
  ctx.inject([TOOLS_SERVICE], (scope) => {
    scope.effect(() => scope.tools.register(defineTool({
      name: UPDATE_TOOL_NAME,
      description: `Check whether a newer release of the dsh-pi-ai-next bundle is published, and report how to upgrade. `
        + `Read-only: it never downloads or installs anything. Use it when the user asks about updates, `
        + `or when a model or provider feature seems to be missing because the bundle is behind.`,
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            current: { type: 'string', required: true, description: 'Version this bundle runs.' },
            latest: { type: 'string', description: 'Newest published version, when the lookup succeeded.' },
            updateAvailable: { type: 'boolean', required: true, description: 'Whether a newer release exists.' },
            releaseUrl: { type: 'string', description: 'Release page of the newer version.' },
            error: { type: 'string', description: 'Why no version could be reported.' },
            report: { type: 'string', required: true, description: 'The result as one sentence for the user.' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: value.report }],
      },
      async execute() {
        const result = await checkForUpdate(currentVersion)
        return { ...result, report: formatUpdateReport(result) }
      },
    })), 'dsh-pi-ai-next: update check tool')
  })
}