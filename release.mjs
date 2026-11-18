import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SHA = /^[a-f0-9]{40}$/u;
const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;
// npm accepts a publish minutes before its registry serves the version metadata and tarball.
const PUBLICATION_WAIT_MS = 10 * 60_000;
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;

export function validateRelease({ manifest, source, tag, head, files }) {
  const version = VERSION.exec(manifest.version ?? '');
  if (!version || version[4]?.split('.').some((part) => /^0\d+$/u.test(part))) {
    throw new Error('Invalid release version');
  }
  if (
    manifest.name !== 'tyxter' ||
    manifest.private ||
    tag !== `v${manifest.version}` ||
    !SHA.test(head)
  ) {
    throw new Error('Package identity or release tag mismatch');
  }
  if (
    source.schema_version !== 2 ||
    source.package_name !== 'tyxter' ||
    source.sdk_version !== manifest.version ||
    !SHA.test(source.source_commit) ||
    source.expected_source_tag !== `sdk-js-v${manifest.version}`
  ) {
    throw new Error('Missing or mismatched verified source provenance');
  }
  const hashes = source.exported_files_sha256;
  if (!hashes || !hashes['package.json'] || !hashes['pnpm-lock.yaml'] || !hashes['src/index.ts']) {
    throw new Error('Missing exported build input hashes');
  }
  const expected = [...Object.keys(hashes), 'SOURCE.json'].sort();
  if (JSON.stringify([...files.keys()].sort()) !== JSON.stringify(expected)) {
    throw new Error('Release contains unrecorded or missing files');
  }
  for (const [path, hash] of Object.entries(hashes)) {
    if (createHash('sha256').update(files.get(path)).digest('hex') !== hash) {
      throw new Error(`Exported build input changed: ${path}`);
    }
  }
  return { version: manifest.version, npmTag: version[4] ? 'alpha' : 'latest' };
}

const sha512 = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

// A 404 is not served yet. A network error, timeout, unreadable body, refused redirect
// (fetch reports it as a network error), 429 or 5xx may pass, so it is reported as
// unreadable for the caller to retry; any other HTTP status fails at once.
async function registryRead(fetchImpl, what, url, timeout = 15_000, parse = (r) => r.json()) {
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
    if (response.ok) return { state: 'published', body: await parse(response) };
  } catch (error) {
    return { state: 'unreadable', reason: `npm ${what} read failed: ${error.message}` };
  }
  if (response.status === 404) return { state: 'unpublished' };
  const reason = `npm ${what} read failed: HTTP ${response.status}`;
  if (response.status === 429 || response.status >= 500) return { state: 'unreadable', reason };
  throw new Error(reason);
}

async function readPublication({ version, head, mainHead, fetchImpl, query = '' }) {
  const read = await registryRead(
    fetchImpl,
    'metadata',
    `https://registry.npmjs.org/tyxter/${encodeURIComponent(version)}${query}`,
  );
  if (read.state === 'unpublished' && head !== mainHead) {
    throw new Error('Only the current public main release may publish a new npm version');
  }
  if (read.state !== 'published') return read;
  const metadata = read.body;
  if (metadata?.name !== 'tyxter' || metadata?.version !== version || metadata?.gitHead !== head) {
    throw new Error('Published version belongs to a different release');
  }
  return { state: 'published', dist: metadata.dist };
}

export async function publicationState({ version, head, mainHead, fetchImpl = fetch }) {
  const { state, reason } = await readPublication({ version, head, mainHead, fetchImpl });
  if (state === 'unreadable') throw new Error(reason);
  return state;
}

// `uploaded` (the sha512 integrity of the tarball this run published) and `npmTag` come
// only from the publishing run: a recovery rebuild may differ in bytes, and a newer
// release may already own the dist-tag.
export async function awaitPublication({
  version,
  head,
  mainHead,
  uploaded,
  npmTag,
  fetchImpl = fetch,
  sleep = pause,
  now = Date.now,
  log = console.log,
}) {
  const started = now();
  const deadline = started + PUBLICATION_WAIT_MS;
  let delay = FIRST_RETRY_MS;
  async function until(missing, read) {
    for (;;) {
      // npm's CDN caches a 404 for 5 minutes per URL, so every poll asks a fresh URL.
      const result = await read(`?t=${now()}`);
      if (result.state === 'published') return result;
      const left = deadline - now();
      if (left <= 0) {
        const waited = `${Math.round((now() - started) / 1000)}s`;
        throw new Error(
          result.reason
            ? `${result.reason}, after waiting ${waited} for ${missing}`
            : `Expected release is missing from npm: ${missing} not served after ${waited}`,
        );
      }
      const wait = Math.min(delay, left);
      log(
        `Waiting for npm to serve ${missing}${result.reason ? ` (${result.reason})` : ''}; next check in ${Math.ceil(wait / 1000)}s (${Math.ceil(left / 1000)}s left)`,
      );
      await sleep(wait);
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    }
  }
  const { dist } = await until(`tyxter@${version} metadata`, (query) =>
    readPublication({ version, head, mainHead, fetchImpl, query }),
  );
  if (dist?.tarball !== `https://registry.npmjs.org/tyxter/-/tyxter-${version}.tgz`) {
    throw new Error('Published version belongs to a different release');
  }
  if (uploaded && dist.integrity !== uploaded) {
    throw new Error('npm serves a different tarball than this run published');
  }
  const { body: bytes } = await until(`the tyxter@${version} tarball`, (query) =>
    registryRead(fetchImpl, 'tarball', `${dist.tarball}${query}`, 60_000, async (response) =>
      Buffer.from(await response.arrayBuffer()),
    ),
  );
  if (sha512(bytes) !== dist.integrity) {
    throw new Error('Published tarball does not match its npm integrity');
  }
  if (npmTag) {
    await until(`tyxter@${version} as the ${npmTag} dist-tag`, async (query) => {
      const read = await registryRead(
        fetchImpl,
        'dist-tag',
        `https://registry.npmjs.org/-/package/tyxter/dist-tags${query}`,
      );
      return read.state === 'published' && read.body?.[npmTag] !== version
        ? { state: 'unpublished' }
        : read;
    });
  }
}

async function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const head = git('rev-parse', 'HEAD');
  const tag = process.env.RELEASE_TAG;
  if (!tag?.startsWith('v') || git('rev-parse', '--verify', `refs/tags/${tag}^{commit}`) !== head) {
    throw new Error('Checkout must be the selected immutable release tag');
  }
  // A tag alone is insufficient: it must belong to the maintained release branch.
  execFileSync('git', ['merge-base', '--is-ancestor', head, 'refs/remotes/origin/main']);
  const files = new Map(
    git('ls-files', '-z')
      .split('\0')
      .filter(Boolean)
      .map((path) => [path, readFileSync(path)]),
  );
  const manifest = JSON.parse(files.get('package.json'));
  const source = JSON.parse(files.get('SOURCE.json'));
  const release = validateRelease({ manifest, source, tag, head, files });
  const mainHead = git('rev-parse', 'refs/remotes/origin/main');
  if (process.argv[2] === 'published') {
    // The publishing run passes the tarball it uploaded; a recovery run passes none.
    const uploaded = process.argv[3];
    await awaitPublication({
      version: release.version,
      head,
      mainHead,
      uploaded: uploaded && sha512(readFileSync(uploaded)),
      npmTag: uploaded && release.npmTag,
    });
    const scope = uploaded ? ` as the uploaded tarball on ${release.npmTag}` : '';
    console.log(`Verified tyxter@${release.version} from ${head}${scope}`);
    return;
  }
  if (process.argv[2] !== 'prepare') throw new Error('Use prepare or published');
  const state = await publicationState({ version: release.version, head, mainHead });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${release.version}\nnpm_tag=${release.npmTag}\nstate=${state}\n`,
    );
  }
  // Preserve the public source commit in the packed manifest for safe retry admission.
  writeFileSync('package.json', `${JSON.stringify({ ...manifest, gitHead: head }, null, 2)}\n`);
  console.log(`Prepared tyxter@${release.version}: ${state}`);
}

if (
  import.meta.url.startsWith('file:') &&
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
