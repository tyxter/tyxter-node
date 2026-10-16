import { afterEach, describe, expect, it, vi } from 'vitest';
import metadata from '../package.json' with { type: 'json' };
import { HttpClient, PublicHttpClient } from './client.js';

afterEach(() => vi.unstubAllGlobals());

describe('SDK identity on API requests', () => {
  it.each([
    ['Node', undefined, undefined, { versions: { node: '24.11.1' } }, 'node/24.11.1'],
    ['Bun', { version: '1.3.0' }, undefined, { versions: { node: '24.0.0' } }, 'bun/1.3.0'],
    ['Deno', undefined, { version: { deno: '2.5.0' } }, undefined, 'deno/2.5.0'],
    ['browser', undefined, undefined, undefined, null],
  ])(
    'identifies %s on authenticated and bootstrap calls',
    async (_name, bun, deno, node, identity) => {
      vi.stubGlobal('Bun', bun);
      vi.stubGlobal('Deno', deno);
      vi.stubGlobal('process', node);
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
      const config = { apiKey: 'test', baseUrl: 'http://test', fetchImpl, defaultTimeoutMs: 1000 };
      for (const client of [new HttpClient(config), new PublicHttpClient(config)]) {
        fetchImpl.mockResolvedValueOnce(new Response('{}'));
        await client.request('GET', '/test');
        const headers = new Headers(fetchImpl.mock.lastCall?.[1]?.headers);
        expect(headers.get('user-agent')).toBe(
          identity ? `tyxter-node/${metadata.version} (${identity})` : null,
        );
      }
    },
  );

  it('does not add SDK identity or credentials to signed storage uploads', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    const client = new HttpClient({
      apiKey: 'secret',
      baseUrl: 'http://test',
      fetchImpl,
      defaultTimeoutMs: 1000,
    });
    await client.requestAbsolute('PUT', 'http://storage/upload', 'payload', {
      'content-type': 'text/plain',
    });
    expect(fetchImpl.mock.lastCall?.[1]?.headers).toEqual({ 'content-type': 'text/plain' });
  });
});
