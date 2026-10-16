import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHA = /^[a-f0-9]{40}$/u;
const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;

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

export async function publicationState({ version, head, mainHead, fetchImpl = fetch }) {
  const response = await fetchImpl(
    `https://registry.npmjs.org/tyxter/${encodeURIComponent(version)}`,
    {
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    },
  );
  if (response.status === 404) {
    if (head !== mainHead)
      throw new Error('Only the current public main release may publish a new npm version');
    return 'unpublished';
  }
  if (!response.ok) throw new Error(`npm metadata read failed: HTTP ${response.status}`);
  const metadata = await response.json();
  if (metadata?.name !== 'tyxter' || metadata?.version !== version || metadata?.gitHead !== head) {
    throw new Error('Published version belongs to a different release');
  }
  return 'published';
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
  const state = await publicationState({
    version: release.version,
    head,
    mainHead: git('rev-parse', 'refs/remotes/origin/main'),
  });
  if (process.argv[2] === 'published') {
    if (state !== 'published') throw new Error('Expected release is missing from npm');
    console.log(`Verified tyxter@${release.version} from ${head}`);
    return;
  }
  if (process.argv[2] !== 'prepare') throw new Error('Use prepare or published');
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
