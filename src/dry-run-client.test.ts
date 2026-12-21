import { afterEach, describe, expect, it, vi } from 'vitest';

import { Tyxter } from './client.js';
import { DRY_RUN_WRITES } from './dry-run.js';
import { DryRunNotHonoredError, TyxterApiError, type DryRunVerdict } from './index.js';

const BASE_URL = 'http://test';
const API_KEY = 'tx_sandbox_aaaaaaaaaaaaaaaaaaaaaaaa';

type CapturedCall = { url: string; method: string; headers: Headers; body: string | undefined };

const VERDICT = {
  object: 'dry_run',
  dry_run: true,
  result: 'would_succeed',
  operation: 'contacts.opt_in',
  environment: 'sandbox',
  trace_id: 'trc_dry',
} satisfies DryRunVerdict;

/**
 * A client over a capturing `fetch`. A request with the dry-run header answers
 * with a verdict, as the API does for a supported write; any other request
 * answers `{}`.
 */
function capture(options: { dryRun?: boolean } = {}) {
  const calls: CapturedCall[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    const body = headers.get('tyxter-dry-run') === 'true' ? VERDICT : {};
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const client = new Tyxter({ apiKey: API_KEY, baseUrl: BASE_URL, fetch: fetchImpl, ...options });
  return { client, calls };
}

type Member = { path: string; invoke: (...args: unknown[]) => unknown };

function isResource(value: unknown): value is object {
  return (
    typeof value === 'object' &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      (value.constructor?.name ?? '').endsWith('Resource'))
  );
}

/**
 * Every callable member of every resource of `client`, nested groups
 * (`billing.plans`, `sandbox.templates`) included. A facade's link to the
 * resource it forwards to (`whatsapp` to `messages`) is not walked again.
 */
function membersOf(client: object): Member[] {
  const roots = Object.entries(client).filter(
    ([, value]) => isResource(value) && Object.getPrototypeOf(value) !== Object.prototype,
  );
  const rootObjects = new Set<unknown>(roots.map(([, value]) => value));
  const members: Member[] = [];
  const visit = (path: string, resource: object): void => {
    const record = resource as Record<string, unknown>;
    const prototype = Object.getPrototypeOf(resource) as object;
    const names =
      prototype === Object.prototype
        ? []
        : Object.getOwnPropertyNames(prototype).filter((name) => name !== 'constructor');
    for (const name of [...names, ...Object.keys(resource)]) {
      const value = record[name];
      if (typeof value === 'function') {
        members.push({
          path: `${path}.${name}`,
          invoke: (...args) => (value as (...a: unknown[]) => unknown).apply(resource, args),
        });
      } else if (isResource(value) && !rootObjects.has(value)) {
        visit(`${path}.${name}`, value);
      }
    }
  };
  for (const [name, resource] of roots) visit(name, resource as object);
  return members;
}

/** Argument shapes tried in turn until a member sends a request to the API. */
const ARGUMENT_SHAPES: unknown[][] = [
  ['id_1', {}, { idempotencyKey: 'idem_1' }],
  [{}, 'idem_1', {}],
  [{}, { idempotencyKey: 'idem_1' }],
  [{ from: 'phone_number_id', to: '+5511999999999', body: 'x', accountId: 'a', userId: 'u' }],
];

/** Calls `member` until it sends an API request; returns those requests and its answer. */
async function exercise(member: Member, calls: CapturedCall[]) {
  for (const args of ARGUMENT_SHAPES) {
    const start = calls.length;
    let result: unknown;
    try {
      result = await member.invoke(...args);
    } catch {
      // `{}` is not a valid answer for every member; the request is what counts.
    }
    const all = calls.slice(start);
    const sent = all.filter((call) => call.url.startsWith(`${BASE_URL}/`));
    if (sent.length > 0) return { all, sent, result };
  }
  throw new Error(`${member.path} sent no API request with any argument shape`);
}

function flatten(spec: object, prefix = ''): string[] {
  return Object.entries(spec).flatMap(([name, value]) =>
    value === true ? [`${prefix}${name}`] : flatten(value as object, `${prefix}${name}.`),
  );
}

describe('client-level dry run', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends Tyxter-Dry-Run: true on every write and on no read, and answers each write with the verdict', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, calls } = capture({ dryRun: true });
    const writes: string[] = [];
    for (const member of membersOf(client)) {
      const { all, sent, result } = await exercise(member, calls);
      // One request each, to the API: a dry run stops at the verdict (`media.upload`
      // uploads no bytes and completes nothing).
      expect(
        all.map((call) => call.url),
        member.path,
      ).toEqual([sent[0]?.url]);
      for (const call of sent) {
        expect(
          call.headers.get('tyxter-dry-run'),
          `${member.path} ${call.method} ${call.url}`,
        ).toBe(call.method === 'GET' ? null : 'true');
      }
      if (sent.some((call) => call.method !== 'GET')) {
        writes.push(member.path);
        expect(result, `${member.path} answers the verdict`).toEqual(VERDICT);
      }
    }
    // The members a dry-run client types as resolving to the verdict are the
    // members that write.
    expect(writes.sort()).toEqual(flatten(DRY_RUN_WRITES).sort());
    // Every verdict was asked for: a dry-run client never warns.
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends no dry-run header from a client without dryRun or with dryRun: false', async () => {
    for (const options of [{}, { dryRun: false }]) {
      const { client, calls } = capture(options);
      for (const member of membersOf(client)) await exercise(member, calls);
      expect(calls.some((call) => call.method !== 'GET')).toBe(true);
      expect(calls.filter((call) => call.headers.has('tyxter-dry-run'))).toEqual([]);
    }
  });

  it('withDryRun() returns a dry-run copy and leaves the client a real one', async () => {
    const { client, calls } = capture();
    const dry = client.withDryRun();
    const optIn = { phone: '+5511999999999', source: 'api' } as const;

    const verdict = await dry.contacts.optIn(optIn, { idempotencyKey: 'idem_dry' });
    await dry.contacts.list({ search: '+5511' });
    await client.contacts.optIn(optIn);

    expect(verdict).toEqual(VERDICT);
    expect(calls.map((call) => [call.method, call.headers.get('tyxter-dry-run')])).toEqual([
      ['POST', 'true'],
      ['GET', null],
      ['POST', null],
    ]);
    expect(calls[0]?.url).toBe(calls[2]?.url);
    expect(calls[0]?.body).toBe(calls[2]?.body);
    expect(calls[0]?.headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(calls[0]?.headers.get('idempotency-key')).toBe('idem_dry');
  });

  it('keeps every send of a dry-run client a dry run, even with dryRun: false', async () => {
    const { client, calls } = capture({ dryRun: true });
    const input = {
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: { type: 'text', text: { body: 'x' } },
    } as const;

    await client.messages.create(input, { dryRun: false });

    expect(calls[0]?.headers.get('tyxter-dry-run')).toBe('true');
    expect(calls[0]?.body).toBe(JSON.stringify(input));
  });

  it('throws the API refusal of a write it cannot dry-run', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            type: 'validation_error',
            code: 'dry_run_unsupported',
            message: 'This write does not support a dry run.',
            param: 'Tyxter-Dry-Run',
          },
        }),
        { status: 400 },
      );
    const client = new Tyxter({ apiKey: API_KEY, baseUrl: BASE_URL, fetch: fetchImpl });

    const refusal = client.withDryRun().webhookEndpoints.delete('we_1');

    await expect(refusal).rejects.toBeInstanceOf(TyxterApiError);
    await expect(refusal).rejects.toMatchObject({ status: 400, code: 'dry_run_unsupported' });
  });

  it('refuses a dryRun option that is not a boolean before any request', () => {
    let fetched = 0;
    const fetchImpl: typeof fetch = async () => {
      fetched += 1;
      return new Response('{}');
    };
    for (const dryRun of ['false', 'true', 1, null]) {
      expect(
        () =>
          new Tyxter({ apiKey: API_KEY, fetch: fetchImpl, dryRun: dryRun as unknown as boolean }),
      ).toThrow(TypeError);
    }
    expect(fetched).toBe(0);
  });

  it('throws DryRunNotHonoredError when the API answers a dry run with a real result, and sends nothing more', async () => {
    // An API that predates the header performs the write and answers 201.
    const contact = { id: 'ct_1', object: 'contact' };
    const session = {
      id: 'mu_1',
      object: 'media_upload',
      upload_url: 'https://storage.test/put',
      upload_method: 'PUT',
      upload_headers: {},
      expires_at: '2026-12-14T00:00:00Z',
    };
    const calls: CapturedCall[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body: undefined,
      });
      const answer = String(url).endsWith('/v1/media/uploads') ? session : contact;
      return new Response(JSON.stringify(answer), { status: 201 });
    };
    const client = new Tyxter({ apiKey: API_KEY, baseUrl: BASE_URL, fetch: fetchImpl });
    const dry = client.withDryRun();
    const optIn = { phone: '+5511999999999', source: 'api' } as const;

    const write = dry.contacts.optIn(optIn);
    await expect(write).rejects.toBeInstanceOf(DryRunNotHonoredError);
    await expect(write).rejects.toMatchObject({
      status: 201,
      method: 'POST',
      path: '/v1/contacts/opt-in',
      body: contact,
    });
    await expect(
      client.messages.create(
        {
          channel: 'whatsapp',
          sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
          recipient: { type: 'phone_e164', id: '+5511999999999' },
          message: { type: 'text', text: { body: 'x' } },
        },
        { dryRun: true },
      ),
    ).rejects.toBeInstanceOf(DryRunNotHonoredError);

    calls.length = 0;
    await expect(
      dry.media.upload({ kind: 'image', mime_type: 'image/png', byte_length: 4, body: 'data' }),
    ).rejects.toBeInstanceOf(DryRunNotHonoredError);
    // The upload session was answered for real; no bytes go to its upload URL.
    expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/v1/media/uploads`]);

    // The same answers to a real write and to a read are returned as they are.
    await expect(client.contacts.optIn(optIn)).resolves.toEqual(contact);
    await expect(dry.contacts.list()).resolves.toEqual(contact);
  });
});

describe('a dry run the client did not ask for', () => {
  const OPT_IN = { phone: '+5511999999999', source: 'api' } as const;
  const SEND = {
    channel: 'whatsapp',
    sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
    recipient: { type: 'phone_e164', id: '+5511999999999' },
    message: { type: 'text', text: { body: 'secret order text' } },
  } as const;
  const FORCED = {
    ...VERDICT,
    dry_run_reason: 'sandbox_key',
    notice:
      'Nothing was sent or changed. Sandbox keys only check requests. Use a production key to make the real call.',
  } satisfies DryRunVerdict;

  /** A client over an API that answers every write with `FORCED`, asked for or not. */
  function forced(
    answer: (method: string) => unknown = (method) => (method === 'GET' ? {} : FORCED),
  ) {
    const calls: CapturedCall[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const method = init?.method ?? 'GET';
      calls.push({
        url: String(url),
        method,
        headers: new Headers(init?.headers),
        body: undefined,
      });
      return new Response(JSON.stringify(answer(method)), { status: 200 });
    };
    const client = new Tyxter({ apiKey: API_KEY, baseUrl: BASE_URL, fetch: fetchImpl });
    return { client, calls };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('warns once per client with the notice, and returns each verdict as the result', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client } = forced();

    await expect(client.contacts.optIn(OPT_IN)).resolves.toEqual(FORCED);
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0]?.[0]);
    expect(text).toContain(FORCED.notice);
    expect(text).toContain(FORCED.operation);
    // Nothing of the request or the key: only the operation and the notice.
    for (const secret of [API_KEY, '+5511999999999', 'secret order text', FORCED.trace_id]) {
      expect(text).not.toContain(secret);
    }

    await expect(client.messages.create(SEND)).resolves.toEqual(FORCED);
    await expect(client.contacts.optIn(OPT_IN)).resolves.toEqual(FORCED);
    expect(warn).toHaveBeenCalledTimes(1);

    // Another client has its own warning.
    await forced().client.contacts.optIn(OPT_IN);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('warns for a reason without a notice, and once for media.upload, which uploads nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reasonOnly = { ...VERDICT, dry_run_reason: 'sandbox_key' } satisfies DryRunVerdict;
    const { client, calls } = forced(() => reasonOnly);

    await expect(
      client.media.upload({ kind: 'image', mime_type: 'image/png', byte_length: 4, body: 'data' }),
    ).resolves.toEqual(reasonOnly);
    expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/v1/media/uploads`]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('Nothing was sent or changed.');
  });

  it('never warns for a dry run that was asked for, nor for a real answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client } = forced();

    // Asked for: per send, on a dry-run copy, and on a dryRun: true client.
    await expect(client.messages.create(SEND, { dryRun: true })).resolves.toEqual(FORCED);
    await expect(client.withDryRun().contacts.optIn(OPT_IN)).resolves.toEqual(FORCED);
    const dryClient = new Tyxter({
      apiKey: API_KEY,
      baseUrl: BASE_URL,
      dryRun: true,
      fetch: async () => new Response(JSON.stringify(FORCED), { status: 200 }),
    });
    await dryClient.contacts.optIn(OPT_IN);
    await dryClient.contacts.list();

    // A real answer, and a read.
    const real = forced(() => ({ id: 'ct_1', object: 'contact' }));
    await expect(real.client.contacts.optIn(OPT_IN)).resolves.toEqual({
      id: 'ct_1',
      object: 'contact',
    });
    await forced(() => FORCED).client.contacts.list();
    expect(warn).not.toHaveBeenCalled();

    // The dry-run copy kept its own state: the client it came from still warns.
    await client.contacts.optIn(OPT_IN);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('never warns for a dry run asked for in the body, and still warns for a later forced one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // The API answers a `dry_run: true` body field with a verdict without a
    // reason, and a write that did not ask with a forced verdict.
    const calls: CapturedCall[] = [];
    const client = new Tyxter({
      apiKey: API_KEY,
      baseUrl: BASE_URL,
      fetch: async (url, init) => {
        const body = typeof init?.body === 'string' ? init.body : undefined;
        calls.push({
          url: String(url),
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
          body,
        });
        const answer = body?.includes('"dry_run":true') ? VERDICT : FORCED;
        return new Response(JSON.stringify(answer), { status: 200 });
      },
    });

    await expect(
      client.contacts.optIn({ ...OPT_IN, dry_run: true } as typeof OPT_IN),
    ).resolves.toEqual(VERDICT);
    expect(calls[0]?.headers.has('tyxter-dry-run')).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    // The client's one warning is still there for a forced dry run.
    await expect(client.contacts.optIn(OPT_IN)).resolves.toEqual(FORCED);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(FORCED.notice);
  });

  it('returns the verdict when console.warn throws or there is no console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
      throw new Error('console closed');
    });
    await expect(forced().client.contacts.optIn(OPT_IN)).resolves.toEqual(FORCED);
    expect(warn).toHaveBeenCalledTimes(1);

    vi.stubGlobal('console', undefined);
    const outcome = await forced().client.contacts.optIn(OPT_IN);
    vi.unstubAllGlobals();
    expect(outcome).toEqual(FORCED);
  });
});
