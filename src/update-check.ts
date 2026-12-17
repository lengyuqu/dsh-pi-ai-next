/**
 * Update detection for this bundle.
 *
 * The Host's `pluginManager.listVersions()` refuses Git-installed packages outright
 * (`"<name> is installed from Git, which lists no versions"`), and this bundle is
 * installed from a pinned GitHub commit, so that path is unusable here. Detection
 * therefore reads the repository's published releases instead: the newest release
 * tag is compared with the version this copy runs.
 *
 * Detection is read-only. It never installs anything, and the reported install
 * spec is the exact pinned commit of that release so the user stays on a reviewed
 * artifact rather than a moving branch.
 *
 * @module dsh-pi-ai-next/update-check
 */

/** Where this bundle's releases are published. */
export const RELEASE_REPOSITORY = 'lengyuqu/dsh-pi-ai-next'

/** Release metadata endpoint; the API's `latest` excludes drafts and prereleases. */
const LATEST_RELEASE_URL = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`

/** Longest response body accepted, so a hostile or broken endpoint cannot exhaust memory. */
const MAX_RESPONSE_BYTES = 256 * 1024

/** How long one lookup may take. */
const REQUEST_TIMEOUT_MS = 10_000

/** One release tag as `version` reports it. */
export interface ReleaseVersion {
  /** Numeric core, `major.minor.patch`. */
  readonly core: readonly [bigint, bigint, bigint]
  /** Prerelease identifiers, empty for a final release. */
  readonly prerelease: readonly string[]
}

/**
 * Parse a release tag or package version into its comparable parts.
 * @param value - tag (`v0.3.4`) or bare version (`0.3.4-rc.1`).
 * @returns the parsed version, or `undefined` when the text is not a SemVer release.
 */
export function parseReleaseVersion(value: unknown): ReleaseVersion | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value)
  if (match === null) return undefined
  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  }
}

/**
 * Order two versions by SemVer precedence.
 * @param left - version to compare.
 * @param right - version to compare against.
 * @returns negative when `left` precedes `right`, positive when it follows, zero when equal.
 */
export function compareVersions(left: ReleaseVersion, right: ReleaseVersion): number {
  for (let index = 0; index < 3; index++) {
    const difference = left.core[index] - right.core[index]
    if (difference !== 0n) return difference > 0n ? 1 : -1
  }
  // A final release outranks any prerelease of the same core.
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const shared = Math.min(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < shared; index++) {
    const a = left.prerelease[index]
    const b = right.prerelease[index]
    if (a === b) continue
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)
    // Numeric identifiers compare numerically and rank below alphanumeric ones.
    if (aNumeric && bNumeric) return BigInt(a) > BigInt(b) ? 1 : -1
    if (aNumeric) return -1
    if (bNumeric) return 1
    return a > b ? 1 : -1
  }
  if (left.prerelease.length === right.prerelease.length) return 0
  return left.prerelease.length > right.prerelease.length ? 1 : -1
}

/** One published release, reduced to what an update decision needs. */
export interface ReleaseInfo {
  /** Version without the leading `v`. */
  readonly version: string
  /** Release page, for the user to read the notes. */
  readonly url: string
  /** Publication time as the API reported it. */
  readonly publishedAt?: string
}

/**
 * Read the newest published release.
 * @param fetchImpl - transport, injectable for tests.
 * @returns the release, or `undefined` when none is published yet.
 * @throws when the endpoint answers with an error status or an unusable body.
 */
export async function fetchLatestRelease(fetchImpl: typeof fetch = fetch): Promise<ReleaseInfo | undefined> {
  const response = await fetchImpl(LATEST_RELEASE_URL, {
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': `dsh-pi-ai-next-update-check`,
    },
  })
  if (response.status === 404) {
    await response.body?.cancel()
    return undefined
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel()
    throw new Error(`release lookup failed: HTTP ${response.status}`)
  }
  const text = await readBounded(response)
  const body: unknown = JSON.parse(text)
  if (typeof body !== 'object' || body === null) throw new Error('release lookup returned no release object')
  const tag: unknown = (body as { tag_name?: unknown }).tag_name
  const url: unknown = (body as { html_url?: unknown }).html_url
  if (typeof tag !== 'string' || typeof url !== 'string') throw new Error('release lookup returned an unusable release')
  const parsed = parseReleaseVersion(tag)
  if (parsed === undefined) throw new Error(`release tag "${tag}" is not a version`)
  const publishedAt: unknown = (body as { published_at?: unknown }).published_at
  return {
    version: tag.replace(/^v/, ''),
    url,
    ...typeof publishedAt === 'string' ? { publishedAt } : {},
  }
}

/**
 * Read a response body, refusing one larger than {@link MAX_RESPONSE_BYTES}.
 * @param response - response whose body is read once.
 * @returns the decoded text.
 */
async function readBounded(response: Response): Promise<string> {
  const declared = response.headers.get('content-length')
  if (declared !== null && Number(declared) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel()
    throw new Error('release lookup returned an oversized body')
  }
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    length += chunk.byteLength
    if (length > MAX_RESPONSE_BYTES) throw new Error('release lookup returned an oversized body')
    chunks.push(chunk)
  }
  const joined = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  // A streaming decode rather than Buffer, so this module needs no Node typings.
  return new TextDecoder('utf-8').decode(joined)
}

/** The outcome of one update check. */
export interface UpdateCheckResult {
  /** Version this copy runs. */
  readonly current: string
  /** Newest published version, when the lookup succeeded. */
  readonly latest?: string
  /** Whether `latest` is newer than `current`. */
  readonly updateAvailable: boolean
  /** Release page of the newer version. */
  readonly releaseUrl?: string
  /** Why the check could not report a version, when it could not. */
  readonly error?: string
}

/**
 * Compare the running version with the newest published release.
 * @param current - version this copy runs.
 * @param fetchImpl - transport, injectable for tests.
 * @returns the comparison, with `error` set instead of `latest` when the lookup failed.
 */
export async function checkForUpdate(current: string, fetchImpl: typeof fetch = fetch): Promise<UpdateCheckResult> {
  let release: ReleaseInfo | undefined
  try {
    release = await fetchLatestRelease(fetchImpl)
  } catch (error) {
    return { current, updateAvailable: false, error: error instanceof Error ? error.message : String(error) }
  }
  if (release === undefined) return { current, updateAvailable: false }
  const currentVersion = parseReleaseVersion(current)
  const latestVersion = parseReleaseVersion(release.version)
  // An unparsable local version cannot be ordered; report the release without claiming it is newer.
  if (currentVersion === undefined || latestVersion === undefined) {
    return { current, latest: release.version, updateAvailable: false, releaseUrl: release.url }
  }
  return {
    current,
    latest: release.version,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
    releaseUrl: release.url,
  }
}
