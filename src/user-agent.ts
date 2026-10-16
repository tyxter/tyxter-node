// Node 20.0–20.9 reads `assert`; newer runtimes read `with`. Dynamic import
// keeps the newer attribute syntax out of the parser on supported older Node.
const jsonImportOptions = {
  with: { type: 'json' },
  assert: { type: 'json' },
};
const { default: metadata } = await import('../package.json', jsonImportOptions);

/** Runtime globals are optional so importing the SDK remains safe in browsers. */
export function sdkUserAgentHeaders(): Record<string, string> {
  const runtime: typeof globalThis & {
    Bun?: { version?: string };
    Deno?: { version?: { deno?: string } };
  } = globalThis;
  // Bun and Deno also expose Node compatibility globals; prefer their own identity.
  const identity = runtime.Bun?.version
    ? `bun/${runtime.Bun.version}`
    : runtime.Deno?.version?.deno
      ? `deno/${runtime.Deno.version.deno}`
      : typeof process !== 'undefined' && process.versions?.node
        ? `node/${process.versions.node}`
        : null;
  return identity ? { 'user-agent': `tyxter-node/${metadata.version} (${identity})` } : {};
}
