/**
 * DSH 0.2.2-rc.5 compatibility for this bundle's duplicate-id adapter slot.
 *
 * Loader chooses the last sibling with an id, while ConfigEditor chooses the
 * first composed row. Keep the workaround on one service instance and one
 * explicitly recognised slot. No prototype, resolver, or unrelated entry is
 * patched. Remove this bridge when the Host supports replacement entries.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { Context } from '@deepseek-ai/cordis'
import { parseEntryYaml, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import type { Entry, EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import type { ConfigEditor } from '@deepseek-ai/dsh-config-editor'
import { composeEntries, loadProfileDirectory, readProfilePatches, reconcileProfilePatches } from '@deepseek-ai/dsh-app-boot'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import yaml from 'js-yaml'
import { isMap, isSeq, parseDocument, Scalar, visit } from 'yaml'

// Cordis's const enum is erased in the packaged Host; exact DSH version is pinned.
const FIBER_ACTIVE = 2
const SLOT = 'llm-pi-ai'
const BASE = '@deepseek-ai/dsh-llm-pi-ai'
const NEXT = 'dsh-pi-ai-next'
const installed = new WeakSet<object>()
type RawConfig = Record<string, unknown>
type LoadedProfile = ReturnType<typeof loadProfileDirectory>
type Configuration = ReturnType<ConfigEditor['configuration']>

function isTarget(entry: Entry): boolean {
  return entry.options.id === SLOT && entry.options.name === NEXT
}

/** Only the known, top-level sibling collision has deterministic last-wins semantics. */
function selected(rows: EntryOptions[]): EntryOptions {
  const matches: Array<{ row: EntryOptions; nested: boolean }> = []
  const walk = (list: EntryOptions[], nested: boolean): void => {
    for (const row of list) {
      if (row.id === SLOT) matches.push({ row, nested })
      if (row.group && Array.isArray(row.config)) walk(row.config as EntryOptions[], true)
    }
  }
  walk(rows, false)
  if (matches.length !== 2 || matches.some(match => match.nested)
    || matches[0].row.name !== BASE || matches[1].row.name !== NEXT
    || matches.some(match => match.row.group)) {
    throw new Error('dsh-pi-ai-next configuration bridge requires exactly the built-in and replacement top-level llm-pi-ai entries')
  }
  return matches[1].row
}

function selectedConfig(patches: PatchOptions[]): RawConfig {
  return structuredClone((selected(composeEntries([patches])).config ?? {}) as RawConfig)
}

function inheritedConfig(loaded: LoadedProfile): RawConfig {
  const patches = loaded.patches.map(patch => {
    if (patch.id !== SLOT || patch.insert !== undefined) return patch
    const rest = { ...patch }
    Reflect.deleteProperty(rest, 'config')
    return rest
  })
  return selectedConfig([...loaded.layers.flatMap(layer => layer.patches), ...patches])
}

/** Refuse to silently reinterpret a user selector for another implementation. */
function assertProfileSelectors(patches: PatchOptions[]): void {
  for (const patch of patches) {
    if (patch.id !== SLOT || patch.insert !== undefined || !Object.hasOwn(patch, 'config')) continue
    if (patch.name !== undefined && patch.name !== NEXT) {
      throw new Error('llm-pi-ai profile configuration has an implementation-specific name selector; review it before saving with dsh-pi-ai-next')
    }
  }
}

/**
 * Install on an explicit instance for integration tests or scoped Host use.
 * The caller owns the returned disposer. Supplying ctx avoids relying on the
 * Host's TypeScript-private ownerContext; the fallback is version-specific.
 */
export function installConfigEditorBridge(editor: ConfigEditor, context?: Context): () => void {
  if (installed.has(editor)) throw new Error('dsh-pi-ai-next configuration bridge is already installed')
  const ctx = context ?? (editor as unknown as { ownerContext?: Context }).ownerContext
  if (ctx === undefined) throw new Error('dsh-pi-ai-next configuration bridge requires a profile context')
  let disposed = false
  const originalEdit = editor.edit
  const originalConfiguration = editor.configuration
  const editDescriptor = Object.getOwnPropertyDescriptor(editor, 'edit')
  const configurationDescriptor = Object.getOwnPropertyDescriptor(editor, 'configuration')
  if (editDescriptor?.configurable === false || configurationDescriptor?.configurable === false) {
    throw new Error('dsh-pi-ai-next cannot wrap this ConfigEditor instance safely')
  }

  const configuration: ConfigEditor['configuration'] = function (): Configuration {
    const values = Reflect.apply(originalConfiguration, editor, []) as Configuration
    if (disposed || !values.some(({ entry }) => isTarget(entry))) return values
    const profile = ctx.profileContext
    const loaded = loadProfileDirectory('dsh', profile.dir, profile.installAnchor)
    const inherited = inheritedConfig(loaded)
    const override = structuredClone((loaded.patches.findLast(
      row => row.id === SLOT && row.config !== undefined,
    )?.config ?? {}) as RawConfig)
    return values.map(row => isTarget(row.entry) ? { ...row, inherited, override } : row)
  }

  const edit: ConfigEditor['edit'] = async function (entry, change): Promise<void> {
    if (disposed || !isTarget(entry)) return Reflect.apply(originalEdit, editor, [entry, change])
    const run = async (): Promise<void> => {
      const profile = ctx.profileContext
      const path = editor.documentPath
      await withFileLock(join(profile.dir, 'package.json'), async () => {
        if (!editor.entries().includes(entry) || entry.fiber === undefined) throw new Error('Configuration entry is no longer available')
        const beforePatches = readProfilePatches('dsh', profile)
        selectedConfig(beforePatches)
        await reconcileProfilePatches(ctx[Context.root], beforePatches, 'dsh')
        if (!editor.entries().includes(entry) || !isTarget(entry)) throw new Error('Configuration entry changed during reload')
        const loaded = loadProfileDirectory('dsh', profile.dir, profile.installAnchor)
        assertProfileSelectors(loaded.patches)
        const current = structuredClone((entry.options.config ?? {}) as RawConfig)
        const inherited = inheritedConfig(loaded)
        const next = change(current, inherited)
        const fiber = entry.fiber
        if (fiber === undefined || fiber.state !== FIBER_ACTIVE) throw new Error('Configuration plugin is no longer active')
        fiber.resolveConfig(next)
        let before: string
        try { before = await readFile(path, 'utf8') }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          before = '[]\n'
        }
        const document = parseDocument(before, {
          customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value: string) => value }],
        })
        if (document.errors[0] !== undefined) throw document.errors[0]
        if (!isSeq(document.contents)) throw new Error('Profile patch must be a YAML sequence')
        document.contents.flow = false
        const index = document.contents.items.findLastIndex((item, index) => isMap(item)
          && document.getIn([index, 'id']) === SLOT && !item.has('insert')
          && (!item.has('name') || document.getIn([index, 'name']) === NEXT))
        if (isDeepStrictEqual(next, inherited)) {
          for (let index = document.contents.items.length - 1; index >= 0; index--) {
            const row = document.contents.items[index]
            if (!isMap(row) || document.getIn([index, 'id']) !== SLOT || row.has('insert')) continue
            row.delete('config')
            if (row.items.length === Number(row.has('id')) + Number(row.has('name'))) document.delete(index)
          }
        } else if (index < 0) {
          // An implementation-specific name here would lose edits on bundle disable.
          document.add(document.createNode({ id: SLOT, config: next }))
        } else {
          const row = document.contents.items[index]
          if (isMap(row) && row.has('name')) {
            // Keep selectors on unrelated fields (disabled, inject, etc.). Only
            // the shared configuration moves into an id-only override.
            const configOnly = row.items.length === Number(row.has('id')) + Number(row.has('name')) + Number(row.has('config'))
            if (configOnly) {
              row.delete('name')
              document.setIn([index, 'config'], document.createNode(next))
            } else {
              row.delete('config')
              document.add(document.createNode({ id: SLOT, config: next }))
            }
          } else document.setIn([index, 'config'], document.createNode(next))
        }
        visit(document, { Map(_key, node) {
          if (node.items.length !== 1 || typeof node.get('__jsExpr') !== 'string') return
          const expression = new Scalar(node.get('__jsExpr'))
          expression.tag = 'tag:yaml.org,2002:js'
          return expression
        } })
        const latest = loadProfileDirectory('dsh', profile.dir, profile.installAnchor)
        const patches = readProfilePatches('dsh', profile, {
          ...latest,
          // 0.3.0 removed `entryListSchema`; `parseEntryYaml` is its public replacement and
          // also reports positions, so a malformed write still fails before touching disk.
          patches: parseEntryYaml(String(document)) as PatchOptions[],
        })
        if (!isDeepStrictEqual(selectedConfig(patches), next)) {
          throw new Error(`Configuration for "${SLOT}" is overridden by a home patch or command-line overlay`)
        }
        await writeFileAtomic(path, String(document), { mode: 0o600 })
        try {
          await reconcileProfilePatches(ctx[Context.root], patches, 'dsh', [SLOT])
        } catch (error) {
          await writeFileAtomic(path, before, { mode: 0o600 })
          await reconcileProfilePatches(ctx[Context.root], beforePatches, 'dsh')
          throw error
        }
      })
    }
    const hmr = ctx.get('hmr') as { runExclusive(run: () => Promise<void>): Promise<void> } | undefined
    await (hmr === undefined ? run() : hmr.runExclusive(run))
  }

  const restore = (name: 'edit' | 'configuration', descriptor: PropertyDescriptor | undefined): void => {
    if (descriptor === undefined) Reflect.deleteProperty(editor, name)
    else Object.defineProperty(editor, name, descriptor)
  }
  Object.defineProperty(editor, 'edit', { value: edit, configurable: true, writable: true })
  try {
    Object.defineProperty(editor, 'configuration', { value: configuration, configurable: true, writable: true })
  } catch (error) {
    restore('edit', editDescriptor)
    throw error
  }
  installed.add(editor)
  return () => {
    if (disposed) return
    disposed = true
    if (Object.getOwnPropertyDescriptor(editor, 'edit')?.value === edit) restore('edit', editDescriptor)
    if (Object.getOwnPropertyDescriptor(editor, 'configuration')?.value === configuration) restore('configuration', configurationDescriptor)
    installed.delete(editor)
  }
}

/** Install with the calling plugin's effect lifetime. */
export function installConfigEditorCompat(ctx: Context): void {
  ctx.effect(() => installConfigEditorBridge(ctx.configEditor, ctx))
}