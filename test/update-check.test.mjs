// Entirely offline: the release endpoint is a loopback HTTP fixture, never GitHub.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { checkForUpdate, compareVersions, fetchLatestRelease, parseReleaseVersion } from '../src/update-check.ts'

/**
 * Serve one canned response on loopback.
 * @param t - test context, which owns the server lifetime.
 * @param handler - request handler.
 * @returns the endpoint URL and the requests it received.
 */
async function endpoint(t, handler) {
  const requests = []
  const server = createServer(async (req, res) => {
    requests.push({ url: req.url, headers: req.headers })
    await handler(req, res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  return { url: `http://127.0.0.1:${server.address().port}`, requests }
}

/**
 * A fetch stand-in that answers with one JSON body, whatever URL it is given.
 * @param body - value to serialize.
 * @param status - HTTP status.
 * @returns the transport.
 */
function jsonFetch(body, status = 200) {
  return async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('release versions parse and order by SemVer precedence', () => {
  const parse = value => {
    const parsed = parseReleaseVersion(value)
    assert.ok(parsed, `expected ${value} to parse`)
    return parsed
  }
  assert.equal(parseReleaseVersion('not-a-version'), undefined)
  assert.equal(parseReleaseVersion('1.2'), undefined)
  assert.equal(parseReleaseVersion(undefined), undefined)

  // Tags may carry a leading v; build metadata is ignored.
  assert.equal(parse('v0.3.4').core.join('.'), '0.3.4')
  assert.equal(parse('0.3.4+build.9').core.join('.'), '0.3.4')

  assert.ok(compareVersions(parse('0.3.4'), parse('0.3.3')) > 0)
  assert.ok(compareVersions(parse('0.3.3'), parse('0.3.4')) < 0)
  assert.equal(compareVersions(parse('v0.3.4'), parse('0.3.4')), 0)
  assert.ok(compareVersions(parse('0.4.0'), parse('0.3.99')) > 0)
  assert.ok(compareVersions(parse('1.0.0'), parse('0.99.99')) > 0)

  // A final release outranks its own prereleases.
  assert.ok(compareVersions(parse('0.3.4'), parse('0.3.4-rc.1')) > 0)
  assert.ok(compareVersions(parse('0.3.4-rc.2'), parse('0.3.4-rc.1')) > 0)
  // Numeric identifiers rank below alphanumeric ones, and compare numerically.
  assert.ok(compareVersions(parse('0.3.4-rc.10'), parse('0.3.4-rc.9')) > 0)
  assert.ok(compareVersions(parse('0.3.4-alpha'), parse('0.3.4-beta')) < 0)
})

test('release lookup reads the newest release tag', async t => {
  const ep = await endpoint(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ tag_name: 'v0.9.9', html_url: 'https://example.invalid/release', published_at: '2026-12-17T00:00:00Z' }))
  })
  const release = await fetchLatestRelease((_url, init) => fetch(ep.url + '/latest', init))
  assert.equal(release.version, '0.9.9')
  assert.equal(release.url, 'https://example.invalid/release')
  assert.equal(release.publishedAt, '2026-12-17T00:00:00Z')
  assert.equal(ep.requests.length, 1)
  assert.match(ep.requests[0].headers.accept, /github/)
})

test('a repository without releases reports none rather than failing', async t => {
  const release = await fetchLatestRelease(jsonFetch({ message: 'Not Found' }, 404))
  assert.equal(release, undefined)
})

test('checkForUpdate compares the running version with the newest release', async () => {
  const newer = await checkForUpdate('0.3.4', jsonFetch({ tag_name: 'v0.3.5', html_url: 'https://example.invalid/r' }))
  assert.equal(newer.current, '0.3.4')
  assert.equal(newer.latest, '0.3.5')
  assert.equal(newer.updateAvailable, true)
  assert.equal(newer.releaseUrl, 'https://example.invalid/r')

  const same = await checkForUpdate('0.3.4', jsonFetch({ tag_name: 'v0.3.4', html_url: 'https://example.invalid/r' }))
  assert.equal(same.updateAvailable, false)

  const older = await checkForUpdate('0.3.4', jsonFetch({ tag_name: 'v0.3.3', html_url: 'https://example.invalid/r' }))
  assert.equal(older.updateAvailable, false)
  assert.equal(older.latest, '0.3.3')
})

test('checkForUpdate reports transport and payload failures instead of throwing', async () => {
  const refused = await checkForUpdate('0.3.4', jsonFetch({ message: 'boom' }, 500))
  assert.equal(refused.updateAvailable, false)
  assert.match(refused.error ?? '', /HTTP 500/)

  const malformed = await checkForUpdate('0.3.4', jsonFetch({ tag_name: 'nightly', html_url: 'https://example.invalid/r' }))
  assert.match(malformed.error ?? '', /not a version/)

  const offline = await checkForUpdate('0.3.4', async () => { throw new Error('network down') })
  assert.match(offline.error ?? '', /network down/)
  assert.equal(offline.current, '0.3.4')
})

test('an oversized release body is refused before it is parsed', async () => {
  const huge = 'x'.repeat(300 * 1024)
  const result = await checkForUpdate('0.3.4', async () => new Response(huge, { status: 200 }))
  assert.equal(result.updateAvailable, false)
  assert.match(result.error ?? '', /oversized/)
})