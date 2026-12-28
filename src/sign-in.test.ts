import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import type * as files from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type CreateMessageRequest, HttpClient, Tyxter } from './client.js';
import {
  readSignIn,
  signInFilePath,
  type TyxterSignIn,
  TyxterSignInError,
  TyxterSignInSession,
  writeSignIn,
} from './sign-in.js';

const API = 'https://api.tyxter.test';
const message = (): Extract<CreateMessageRequest, { channel: 'whatsapp' }> => ({
  channel: 'whatsapp',
  sender: { type: 'whatsapp_phone_number', id: 'phone_1' },
  recipient: { type: 'phone_e164', id: '+5511900000001' },
  message: { type: 'text', text: { body: 'Oi' } },
});
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const stored = (fields: Partial<TyxterSignIn> = {}): TyxterSignIn => ({
  api_url: API,
  access_token: 'access-1',
  access_token_expires_at: inMinutes(30),
  refresh_token: 'renew-1',
  project: { name: 'Loja online' },
  ...fields,
});

type Files = typeof files;

/** Makes some file operations fail as a full disk or a mounted file does. */
function stubFiles(overrides: (real: Files) => Partial<Files>) {
  const load = process.getBuiltinModule;
  vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) => {
    const real = load(id) as Files;
    return id === 'node:fs/promises' ? { ...real, ...overrides(real) } : real;
  }) as typeof load);
}
const refusal = (code: string, status: number) =>
  Response.json({ error: { type: 'authentication_error', code, message: 'No.' } }, { status });
const VERDICT = {
  object: 'dry_run',
  dry_run: true,
  result: 'would_succeed',
  operation: 'messages.create',
  environment: 'production',
  trace_id: 'trc_1',
};
/** What another process does once this one was silent for longer than its lock lasts. */
async function takeOver<T>(work: () => Promise<T>): Promise<T> {
  const old = new Date(Date.now() - 60_000);
  await utimes(`${signInFilePath()}.lock`, old, old);
  return work();
}
const failure = (code: string) => Object.assign(new Error(code), { code });

/** An API that renews like the real one: every renewal token works once. */
function api({
  refuse = [] as string[],
  delayMs = 0,
  firstAnswer = undefined as (() => Response) | undefined,
} = {}) {
  let live = 'renew-1';
  let issued = 1;
  let replaced: string | null = null;
  const renewals: URLSearchParams[] = [];
  const renewalOptions: (RequestInit | undefined)[] = [];
  const requests: { url: string; authorization: string | null }[] = [];
  const sent: {
    call: string;
    headers: Record<string, string>;
    body: unknown;
  }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === `${API}/oauth/token`) {
      const body = new URLSearchParams(String(init?.body));
      renewals.push(body);
      renewalOptions.push(init);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      // A renewal token that was just replaced still renews, as on the server.
      if (![live, replaced].includes(body.get('refresh_token')))
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      issued += 1;
      replaced = live;
      live = `renew-${issued}`;
      if (firstAnswer && renewals.length === 1) return firstAnswer();
      return Response.json({
        access_token: `access-${issued}`,
        refresh_token: live,
        expires_in: 3600,
      });
    }
    const authorization = new Headers(init?.headers).get('authorization');
    requests.push({ url, authorization });
    sent.push({
      call: `${init?.method} ${url}`,
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: init?.body,
    });
    return refuse.includes(authorization?.replace('Bearer ', '') ?? '')
      ? Response.json(
          {
            error: {
              type: 'authentication_error',
              code: 'sign_in_token_invalid',
              message: 'Run tyxter login.',
            },
          },
          { status: 401 },
        )
      : Response.json(
          new Headers(init?.headers).has('tyxter-dry-run') ? VERDICT : { object: 'account' },
        );
  };
  return {
    fetchImpl,
    renewals,
    renewalOptions,
    requests,
    sent,
    end: () => {
      live = 'none';
      replaced = null;
    },
  };
}

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'tyxter-sign-in-'));
  vi.stubEnv('TYXTER_CONFIG_DIR', directory);
  vi.stubEnv('TYXTER_API_KEY', '');
  vi.stubEnv('TYXTER_PROFILE', '');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

describe('new Tyxter() without a key', () => {
  it('uses the stored sign-in against the API it was made for', async () => {
    await writeSignIn(stored());
    const { fetchImpl, renewals, requests } = api();
    await new Tyxter({ fetch: fetchImpl }).account.retrieve();
    expect(requests).toEqual([{ url: `${API}/v1/account`, authorization: 'Bearer access-1' }]);
    expect(renewals).toHaveLength(0);
  });

  it.each([
    ['a key passed in code', { apiKey: 'key-in-code' }, 'key-in-env', 'Bearer key-in-code'],
    ['TYXTER_API_KEY', {}, 'key-in-env', 'Bearer key-in-env'],
  ])('prefers %s over the sign-in', async (_name, options, inEnvironment, expected) => {
    await writeSignIn(stored());
    vi.stubEnv('TYXTER_API_KEY', inEnvironment);
    const { fetchImpl, requests } = api();
    await new Tyxter({ ...options, baseUrl: API, fetch: fetchImpl }).account.retrieve();
    expect(requests[0]?.authorization).toBe(expected);
  });

  it.each([
    ['a key', { apiKey: 'key' }],
    ['a stored sign-in', {}],
  ])('sends what the caller passed at the call, with %s', async (_name, options) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const bodies: string[] = [];
    const { fetchImpl } = api();
    const client = new Tyxter({
      ...options,
      fetch: (input, init) => {
        if (!String(input).endsWith('/oauth/token')) bodies.push(String(init?.body));
        return fetchImpl(input, init);
      },
    });
    const reused = message();
    const sent = ['+5511900000001', '+5511900000002'].map((id) => {
      reused.recipient = { type: 'phone_e164', id };
      return client.messages.create(reused);
    });
    await Promise.all(sent);
    // Two parallel sends may arrive in either order.
    expect(bodies.map((body) => JSON.parse(body).recipient.id).sort()).toEqual([
      '+5511900000001',
      '+5511900000002',
    ]);
  });

  it('starts a request with a key before the call returns, as it always did', () => {
    const { fetchImpl, requests } = api();
    void new Tyxter({ apiKey: 'key', baseUrl: API, fetch: fetchImpl }).account.retrieve();
    expect(requests).toHaveLength(1);
  });

  it('never sends the key in the environment for a passed one that is blank or undefined', async () => {
    vi.stubEnv('TYXTER_API_KEY', 'key-of-another-account');
    await writeSignIn(stored());
    const { fetchImpl, requests, renewals } = api();
    // `null` and `undefined` are what a missing setting often is.
    for (const apiKey of ['', null as never, undefined]) {
      const blank = new Tyxter({
        apiKey,
        baseUrl: API,
        fetch: async (input, init) => {
          await fetchImpl(input, init);
          return refusal('invalid_api_key', 401);
        },
      });
      await expect(blank.account.retrieve()).rejects.toMatchObject({ code: 'invalid_api_key' });
    }
    // `apiKey: process.env.TYXTER_API_KEY` where that variable is not set.
    vi.stubEnv('TYXTER_API_KEY', '');
    await new Tyxter({ apiKey: undefined, fetch: fetchImpl }).account.retrieve();
    expect(requests.map(({ authorization }) => authorization)).toEqual([
      'Bearer',
      'Bearer null',
      'Bearer',
      'Bearer access-1',
    ]);
    expect(renewals).toHaveLength(0);
  });

  it('needs no arguments', async () => {
    await writeSignIn(stored());
    const { fetchImpl, requests } = api();
    vi.stubGlobal('fetch', fetchImpl);
    await new Tyxter().account.retrieve();
    expect(requests[0]?.authorization).toBe('Bearer access-1');
  });

  it('renews an expired access token once for requests made together and stores the new pair', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewals, renewalOptions, requests } = api({ delayMs: 20 });
    const client = new Tyxter({ fetch: fetchImpl });
    await Promise.all([client.account.retrieve(), client.account.retrieve()]);
    expect(requests.map((request) => request.authorization)).toEqual([
      'Bearer access-2',
      'Bearer access-2',
    ]);
    expect(renewals.map((body) => Object.fromEntries(body))).toEqual([
      { grant_type: 'refresh_token', client_id: 'tyxter-cli', refresh_token: 'renew-1' },
    ]);
    expect(renewalOptions[0]).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    const renewed = await readSignIn();
    expect(renewed).toMatchObject({
      access_token: 'access-2',
      refresh_token: 'renew-2',
      project: { name: 'Loja online' },
    });
    const minutesLeft = (Date.parse(renewed?.access_token_expires_at ?? '') - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(59);
    expect(minutesLeft).toBeLessThanOrEqual(60);
  });

  it('sends a refused request once more with a renewed token, and only once', async () => {
    await writeSignIn(stored());
    const first = api({ refuse: ['access-1'] });
    await new Tyxter({ fetch: first.fetchImpl }).account.retrieve();
    expect(first.requests.map((request) => request.authorization)).toEqual([
      'Bearer access-1',
      'Bearer access-2',
    ]);

    await writeSignIn(stored());
    const always = api({ refuse: ['access-1', 'access-2'] });
    await expect(new Tyxter({ fetch: always.fetchImpl }).account.retrieve()).rejects.toThrow();
    expect(always.requests).toHaveLength(2);
  });

  it('repeats a refused write unchanged, and no other failure', async () => {
    await writeSignIn(stored());
    const { fetchImpl, sent } = api({ refuse: ['access-1'] });
    const passed = message();
    const client = new Tyxter({
      fetch: async (input, init) => {
        const answer = await fetchImpl(input, init);
        passed.recipient = { type: 'phone_e164', id: '+5511900000009' };
        return answer;
      },
      dryRun: true,
    });
    const verdict = await client.messages.create(passed, {
      idempotencyKey: 'once',
      traceId: 'trc_1',
    });
    expect(verdict).toEqual(VERDICT);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({
      ...sent[0],
      headers: { ...sent[0]?.headers, authorization: 'Bearer access-2' },
    });
    expect(sent[1]).toMatchObject({
      call: `POST ${API}/v1/messages`,
      body: JSON.stringify(message()),
      headers: { 'idempotency-key': 'once', 'tyxter-trace-id': 'trc_1', 'tyxter-dry-run': 'true' },
    });
  });

  it.each<[string, () => Response, object, { apiKey?: string }?]>([
    [
      'a missing permission',
      () =>
        Response.json(
          {
            error: {
              type: 'authorization_error',
              code: 'insufficient_scope',
              message: 'Missing required scope: payments:write. Use an API key.',
            },
          },
          { status: 403 },
        ),
      {
        status: 403,
        code: 'insufficient_scope',
        message: 'Missing required scope: payments:write. Use an API key.',
      },
    ],
    [
      'another 401',
      () => refusal('invalid_api_key', 401),
      { status: 401, code: 'invalid_api_key' },
    ],
    [
      'the same code on a failure',
      () => refusal('sign_in_token_invalid', 500),
      { status: 500, code: 'sign_in_token_invalid' },
    ],
    [
      'no answer',
      () => {
        throw new TypeError('fetch failed');
      },
      { name: 'TypeError' },
    ],
    [
      'the same refusal of a key',
      () => refusal('sign_in_token_invalid', 401),
      { status: 401, code: 'sign_in_token_invalid' },
      { apiKey: 'key' },
    ],
  ])('never repeats a write after %s', async (_name, answer, error, options) => {
    await writeSignIn(stored());
    const sent: RequestInit[] = [];
    const client = new Tyxter({
      ...options,
      fetch: async (_input, init) => {
        sent.push(init ?? {});
        return answer();
      },
    });
    await expect(client.messages.create(message())).rejects.toMatchObject(error);
    expect(sent).toHaveLength(1);
    // Only a sign-in's request stays at its API; a key's follows redirects as before.
    expect(sent[0]?.redirect).toBe(options ? undefined : 'error');
  });

  it('is not sent under a login that took the place of its own while it waited', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const file = signInFilePath();
    await writeFile(`${file}.lock`, `1@another-host@id`);
    const { fetchImpl, requests, renewals } = api();
    const sent = new Tyxter({ fetch: fetchImpl }).messages.create(message());
    const refused = expect(sent).rejects.toMatchObject({ code: 'sign_in_changed' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const other = stored({ access_token: 'other-project', connection_id: 'other' });
    await writeFile(file, JSON.stringify({ version: 1, sign_ins: { default: other } }));
    await rm(`${file}.lock`);
    await refused;
    expect([...requests, ...renewals]).toEqual([]);
  });

  it('does not repeat a write under a login that took the place of its own', async () => {
    await writeSignIn(stored());
    const { fetchImpl, sent } = api({ refuse: ['access-1'] });
    const client = new Tyxter({
      fetch: async (input, init) => {
        const answer = await fetchImpl(input, init);
        // As a program does that changes what it read.
        const read = (await readSignIn()) ?? stored();
        await writeSignIn({ ...read, access_token: 'other-project', refresh_token: 'other' });
        return answer;
      },
    });
    await expect(client.messages.create(message())).rejects.toMatchObject({
      code: 'sign_in_changed',
    });
    expect(sent).toHaveLength(1);
  });

  it('names the login when a renewed token is refused too', async () => {
    await writeSignIn(stored());
    const { fetchImpl } = api({ refuse: ['access-1', 'access-2'] });
    const refused = new Tyxter({ fetch: fetchImpl }).account.retrieve();
    await expect(refused).rejects.toBeInstanceOf(TyxterSignInError);
    await expect(refused).rejects.toMatchObject({
      code: 'sign_in_ended',
      message: expect.stringContaining('npx @tyxter/cli login'),
      cause: { code: 'sign_in_token_invalid' },
    });
    // Named for the sign-in that was refused, whatever the file holds by now.
    const sandbox = 'tyxter_at_sandbox_1';
    await writeSignIn(stored({ access_token: sandbox }), 'work');
    const session = new TyxterSignInSession({ profile: 'work' });
    const credential = await session.credential();
    await writeSignIn(null, 'work');
    expect(session.ended(credential, null).message).toContain('login --sandbox --profile work');
  });

  it.each(['v1/account', '@evil.example/v1/account', '.evil.example/v1/account'])(
    'never sends the sign-in where the path leads elsewhere: %s',
    async (path) => {
      await writeSignIn(stored());
      const { fetchImpl, requests } = api();
      const http = new HttpClient({
        signIn: new TyxterSignInSession(),
        baseUrl: undefined,
        fetchImpl,
        defaultTimeoutMs: 1_000,
      });
      await expect(http.request('GET', path)).rejects.toMatchObject({
        code: 'sign_in_for_another_api',
      });
      expect(requests).toHaveLength(0);
    },
  );

  it('counts the time to prepare a request against its timeout, as it always did', async () => {
    const slow = {
      ...message(),
      toJSON: () => {
        const end = Date.now() + 60;
        while (Date.now() < end);
        return {};
      },
    };
    // Answers 25 ms after it was sent, unless it is aborted first.
    const fetchImpl: typeof fetch = (_input, init) =>
      new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        setTimeout(() => resolve(Response.json({ object: 'message' })), 25);
      });
    const client = new Tyxter({
      apiKey: 'key',
      baseUrl: API,
      fetch: fetchImpl,
      defaultTimeoutMs: 50,
    });
    await expect(client.messages.create(message())).resolves.toEqual({ object: 'message' });
    await expect(client.messages.create(slow)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends no credential to the storage of an upload, and one to the API around it', async () => {
    await writeSignIn(stored());
    const sent: [string, string | null][] = [];
    const client = new Tyxter({
      fetch: async (input, init) => {
        const url = String(input);
        sent.push([url, new Headers(init?.headers).get('authorization')]);
        if (url === 'https://storage.example/signed') return new Response(null, { status: 200 });
        return Response.json({
          id: 'mda_1',
          upload_url: 'https://storage.example/signed',
          upload_method: 'PUT',
          upload_headers: {},
        });
      },
    });
    await client.media.upload({
      purpose: 'message',
      mime_type: 'text/plain',
      byte_length: 1,
      body: 'x',
    } as never);
    expect(sent).toEqual([
      [expect.stringContaining(API), 'Bearer access-1'],
      ['https://storage.example/signed', null],
      [expect.stringContaining(API), 'Bearer access-1'],
    ]);
  });

  it('keeps its key in a dry-run copy', async () => {
    vi.stubEnv('TYXTER_API_KEY', 'key-in-env');
    const { fetchImpl, requests } = api();
    const client = new Tyxter({ baseUrl: API, fetch: fetchImpl });
    vi.stubEnv('TYXTER_API_KEY', 'another-key');
    await client.withDryRun().messages.create(message());
    expect(requests[0]?.authorization).toBe('Bearer key-in-env');
  });

  it('never takes up a key set later in a dry-run copy of a signed-in client', async () => {
    await writeSignIn(stored());
    const { fetchImpl, requests } = api();
    const client = new Tyxter({ fetch: fetchImpl });
    vi.stubEnv('TYXTER_API_KEY', 'key-of-another-account');
    await client
      .withDryRun()
      .messages.create(message())
      .catch(() => undefined);
    expect(requests.map(({ authorization }) => authorization)).toEqual(['Bearer']);
  });

  it.each([
    [
      'without a home directory',
      'node:os',
      {
        platform: () => 'linux',
        homedir: () => {
          throw new Error('ENOENT');
        },
      },
    ],
    ['on an edge runtime without these modules', 'node:os', undefined],
  ])('asks for a key %s', async (_name, missing, replacement) => {
    vi.stubEnv('TYXTER_CONFIG_DIR', '');
    vi.stubEnv('XDG_CONFIG_HOME', '');
    const load = process.getBuiltinModule;
    vi.spyOn(process, 'getBuiltinModule').mockImplementation(((id: string) =>
      id === missing ? replacement : load(id as never)) as never);
    const { fetchImpl, requests } = api();
    await expect(new Tyxter({ fetch: fetchImpl }).account.retrieve()).rejects.toMatchObject({
      code: 'credentials_missing',
      message: expect.stringContaining('set TYXTER_API_KEY'),
    });
    expect(requests).toHaveLength(0);
  });

  it('never sends the sign-in to another API', async () => {
    await writeSignIn(stored());
    const { fetchImpl, requests } = api();
    const client = new Tyxter({ baseUrl: 'https://other.example', fetch: fetchImpl });
    await expect(client.account.retrieve()).rejects.toMatchObject({
      code: 'sign_in_for_another_api',
    });
    expect(requests).toHaveLength(0);
  });

  it('names the command to run without credentials and after the sign-in ended', async () => {
    const { fetchImpl, end } = api();
    const client = new Tyxter({ fetch: fetchImpl });
    const missing = client.account.retrieve();
    await expect(missing).rejects.toBeInstanceOf(TyxterSignInError);
    await expect(missing).rejects.toMatchObject({
      code: 'credentials_missing',
      message: expect.stringContaining('npx @tyxter/cli login'),
    });

    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    end();
    await expect(client.account.retrieve()).rejects.toMatchObject({
      code: 'sign_in_ended',
      message: expect.stringContaining('npx @tyxter/cli login'),
    });
  });
});

describe('the stored sign-in', () => {
  it('is renewed once when two processes need it at the same moment', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewals } = api({ delayMs: 40 });
    const processes = [1, 2].map(() => new TyxterSignInSession({ fetch: fetchImpl }));
    const tokens = await Promise.all(processes.map((session) => session.credential()));
    expect(tokens.map((token) => token.accessToken)).toEqual(['access-2', 'access-2']);
    expect(renewals).toHaveLength(1);
  });

  it.each([
    ['its process died', `${spawnSync(process.execPath, ['--version']).pid}@${hostname()}`, 0],
    ['it is older than any renewal', `${process.pid}@${hostname()}`, 60_000],
  ])('is renewed past a lock when %s', async (_name, holder, ageMs) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const lock = `${signInFilePath()}.lock`;
    await writeFile(lock, `${holder}@left`);
    await writeFile(`${signInFilePath()}.left.tmp`, 'half a sign-in');
    const since = new Date(Date.now() - ageMs);
    await utimes(lock, since, since);
    const { fetchImpl } = api();
    const { accessToken } = await new TyxterSignInSession({ fetch: fetchImpl }).credential();
    expect(accessToken).toBe('access-2');
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it.each<[string, (real: Files) => Partial<Files>]>([
    [
      'the directory is read-only',
      () => ({
        mkdir: async () => {
          throw failure('EROFS');
        },
      }),
    ],
    [
      'the file itself is read-only',
      () => ({
        access: async () => {
          throw failure('EACCES');
        },
      }),
    ],
    [
      'the disk is full',
      (real) => ({
        writeFile: async (path, data, options) => {
          if (String(data).length > 1_000) throw failure('ENOSPC');
          return real.writeFile(path, data, options);
        },
      }),
    ],
    [
      'the mounted file was replaced on the host',
      (real) => ({
        stat: (async (path: string) => {
          const found = await real.stat(path);
          return path.endsWith('.json') ? { ...found, nlink: 0 } : found;
        }) as unknown as Files['stat'],
      }),
    ],
  ])('is not spent when %s', async (_name, overrides) => {
    await writeSignIn(
      stored({ access_token_expires_at: new Date(Date.now() + 30_000).toISOString() }),
    );
    stubFiles(overrides);
    const { fetchImpl, renewals } = api();
    const session = new TyxterSignInSession({ fetch: fetchImpl });
    // Too close to its end to be used by choice, but it still works.
    const credential = await session.credential();
    expect(credential.accessToken).toBe('access-1');
    await expect(session.credential(credential)).rejects.toMatchObject({
      code: 'sign_in_not_saved',
    });
    expect(renewals).toHaveLength(0);
    expect((await readdir(directory)).sort()).toEqual(['credentials.json']);
  });

  it('leaves nothing behind when the disk is too full to lock', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    stubFiles((real) => ({
      writeFile: async (path, _data, options) => {
        await real.writeFile(path, '', options);
        throw failure('ENOSPC');
      },
    }));
    await expect(
      new TyxterSignInSession({ fetch: api().fetchImpl }).credential(),
    ).rejects.toThrow();
    await expect(writeSignIn(stored())).rejects.toThrow('ENOSPC');
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it('says what failed, not that nothing was spent, when saving fails after a renewal', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    stubFiles(() => ({
      open: async () => {
        throw failure('EACCES');
      },
    }));
    const session = new TyxterSignInSession({ fetch: api().fetchImpl });
    await expect(session.credential()).rejects.toMatchObject({ code: 'EACCES' });
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it('is replaced after another program held the file for a moment', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    let held = 2;
    const replaced: unknown[] = [];
    const opened: unknown[] = [];
    stubFiles((real) => ({
      rename: async (from, to) => {
        if (held-- > 0) throw failure('EPERM');
        await real.rename(from, to);
        replaced.push(to);
      },
      open: async (path, ...rest) => {
        opened.push(path);
        return real.open(path, ...rest);
      },
    }));
    await new TyxterSignInSession({ fetch: api().fetchImpl }).credential();
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-2' });
    expect(replaced).toEqual([signInFilePath()]);
    expect(opened).not.toContain(signInFilePath());
  });

  it('is renewed five minutes before its access token ends', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(5.5) }));
    const session = new TyxterSignInSession({ fetch: api().fetchImpl });
    expect((await session.credential()).accessToken).toBe('access-1');
    await writeSignIn(stored({ access_token_expires_at: inMinutes(4.5) }));
    expect((await session.credential()).accessToken).toBe('access-2');
  });

  it.each<[string, () => Response]>([
    ['is limited', () => Response.json({ error: { code: 'rate_limited' } }, { status: 429 })],
    ['is down', () => new Response('<html>', { status: 503 })],
    [
      'cannot be reached',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
  ])('keeps working on what is left of it while the API %s', async (_name, answer) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(3) }));
    const session = new TyxterSignInSession({ fetch: async () => answer() });
    const credential = await session.credential();
    expect(credential.accessToken).toBe('access-1');
    // Refused by the API or past its end, it is no use: then the reason is told.
    const told = { code: 'sign_in_not_renewed' };
    await expect(session.credential(credential)).rejects.toMatchObject(told);
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-1) }));
    await expect(session.credential()).rejects.toMatchObject(told);
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-1' });
  });

  it('waits for a lock held on another machine and never removes one it does not hold', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const lock = `${signInFilePath()}.lock`;
    const deadHere = spawnSync(process.execPath, ['--version']).pid;
    await writeFile(lock, `${deadHere}@another-machine@x`);
    const { fetchImpl, renewals } = api();
    const renewed = new TyxterSignInSession({
      fetch: async (input, init) => {
        if (renewals.length === 0) await writeFile(lock, 'somebody else');
        return fetchImpl(input, init);
      },
    }).credential();
    const waited = () => new Promise((resolve) => setTimeout(resolve, 100));
    await waited();
    expect(renewals).toHaveLength(0);
    await rm(lock);
    await waited();
    expect(renewals).toHaveLength(1);
    expect(await readFile(lock, 'utf8')).toBe('somebody else');
    await rm(lock);
    expect((await renewed).accessToken).toBe('access-2');
    expect(renewals).toHaveLength(1);
  });

  it('does not undo a login or logout that happened while it was renewed', async () => {
    for (const next of [stored({ access_token: 'new-login', refresh_token: 'new-login' }), null]) {
      await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
      const { fetchImpl } = api();
      const session = new TyxterSignInSession({
        fetch: async (input, init) => {
          const sign_ins = next ? { default: next } : {};
          await writeFile(signInFilePath(), JSON.stringify({ version: 1, sign_ins }));
          return fetchImpl(input, init);
        },
      });
      expect((await session.credential()).accessToken).toBe('access-2');
      expect(await readSignIn()).toEqual(next);
    }
  });

  it('is saved into a file that can be written but not replaced', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    stubFiles(() => ({
      rename: async () => {
        throw failure('EBUSY');
      },
    }));
    await new TyxterSignInSession({ fetch: api().fetchImpl }).credential();
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-2' });
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it.each<[string, () => Response]>([
    [
      'got lost',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'was cut off',
      () => new Response(new ReadableStream({ start: (c) => c.error(new Error('terminated')) })),
    ],
    ['came back as a gateway error', () => new Response('<html>', { status: 502 })],
    ['came back incomplete', () => new Response('{"access_token":"acc', { status: 200 })],
  ])('survives an answer that %s after the API renewed it', async (_name, firstAnswer) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewals } = api({ firstAnswer });
    const { accessToken } = await new TyxterSignInSession({ fetch: fetchImpl }).credential();
    expect(accessToken).toBe('access-3');
    expect(renewals).toHaveLength(2);
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-3' });
  });

  it('is never forwarded to where a renewal is redirected', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewalOptions } = api();
    await new TyxterSignInSession({ fetch: fetchImpl }).credential();
    expect(renewalOptions[0]).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
  });

  it.each([
    ['no new renewal token', { access_token: 'access-2', expires_in: 3600 }],
    ['an empty access token', { access_token: '', refresh_token: 'renew-2', expires_in: 3600 }],
    ['an empty renewal token', { access_token: 'access-2', refresh_token: '', expires_in: 3600 }],
    ['no time left', { access_token: 'access-2', refresh_token: 'renew-2', expires_in: 0 }],
  ])('is kept when an answer has %s', async (_name, answer) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const session = new TyxterSignInSession({
      fetch: async () => Response.json(answer),
    });
    await expect(session.credential()).rejects.toMatchObject({ code: 'sign_in_not_renewed' });
    expect(await readSignIn()).toMatchObject({
      access_token: 'access-1',
      refresh_token: 'renew-1',
    });
  });

  it('keeps what another profile saved while this one was renewed', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl } = api();
    const session = new TyxterSignInSession({
      fetch: async (input, init) => {
        const content = JSON.parse(await readFile(signInFilePath(), 'utf8'));
        content.sign_ins.sandbox = stored({ access_token: 'saved-meanwhile' });
        await writeFile(signInFilePath(), JSON.stringify(content));
        return fetchImpl(input, init);
      },
    });
    await session.credential();
    expect((await readSignIn('sandbox'))?.access_token).toBe('saved-meanwhile');
    expect((await readSignIn())?.access_token).toBe('access-2');
  });

  it('is readable by this user only and leaves other profiles alone', async () => {
    await writeSignIn(stored());
    await writeSignIn(stored({ access_token: 'sandbox' }), 'sandbox');
    vi.stubEnv('TYXTER_PROFILE', 'sandbox');
    expect((await readSignIn())?.access_token).toBe('sandbox');
    await writeSignIn(null);
    expect(await readSignIn()).toBeNull();
    expect((await readSignIn('default'))?.access_token).toBe('access-1');
    expect((await stat(signInFilePath())).mode & 0o777).toBe(0o600);
    vi.stubEnv('TYXTER_CONFIG_DIR', join(directory, 'new'));
    await writeSignIn(stored());
    expect((await stat(join(directory, 'new'))).mode & 0o777).toBe(0o700);
  });

  it.each(['', '{"version":1', '[]', '{"version":1}'])(
    'names the login when the file is damaged (%j), and that login repairs it',
    async (damaged) => {
      await writeFile(signInFilePath(), damaged);
      await expect(readSignIn()).rejects.toMatchObject({
        code: 'credentials_missing',
        message: expect.stringContaining('npx @tyxter/cli login'),
      });
      await writeSignIn(stored());
      expect((await readSignIn())?.access_token).toBe('access-1');
    },
  );

  it.each([
    ['default', 'tyxter_at_live_x', ''],
    ['sandbox', 'tyxter_at_sandbox_x', ' --sandbox'],
    ['work', 'tyxter_at_live_x', ' --profile work'],
    ['work', 'tyxter_at_sandbox_x', ' --sandbox --profile work'],
    ['default', 'tyxter_at_sandbox_x', ' --sandbox --profile default'],
    ["it's $(x)", 'tyxter_at_live_x', " --profile 'it'\\''s $(x)'"],
  ])('names the login for its own profile (%s, %s)', async (profile, access_token, flags) => {
    vi.stubEnv('TYXTER_PROFILE', profile);
    await writeSignIn(stored({ access_token, access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, end } = api();
    end();
    await expect(new TyxterSignInSession({ fetch: fetchImpl }).credential()).rejects.toMatchObject({
      code: 'sign_in_ended',
      message: expect.stringContaining(
        `\`npx @tyxter/cli login${flags} --config-dir ${directory}\``,
      ),
    });
  });

  it('is made private again when it can only be written in place', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    await chmod(signInFilePath(), 0o644);
    stubFiles(() => ({
      rename: async () => {
        throw failure('EBUSY');
      },
    }));
    await new TyxterSignInSession({ fetch: api().fetchImpl }).credential();
    expect((await stat(signInFilePath())).mode & 0o777).toBe(0o600);
  });

  it('is read again when another process is in the middle of writing it', async () => {
    await writeSignIn(stored());
    const whole = await readFile(signInFilePath(), 'utf8');
    await writeFile(signInFilePath(), whole.slice(0, 40));
    setTimeout(() => void writeFile(signInFilePath(), whole), 60);
    const { accessToken } = await new TyxterSignInSession().credential();
    expect(accessToken).toBe('access-1');
  });

  it('does not hand a refused token back from a renewal that somebody else started', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(3) }));
    const session = new TyxterSignInSession({
      fetch: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return Response.json({}, { status: 429 });
      },
    });
    const [ahead, refused] = await Promise.allSettled([
      session.credential(),
      session.credential({
        accessToken: 'access-1',
        apiUrl: API,
        connectionId: (await readSignIn())?.connection_id,
      }),
    ]);
    expect(ahead).toMatchObject({ status: 'fulfilled', value: { accessToken: 'access-1' } });
    expect(refused).toMatchObject({
      status: 'rejected',
      reason: { code: 'sign_in_not_renewed' },
    });
  });

  it.each([
    ['has no address', { ...stored(), api_url: undefined }],
    ['has no valid end', { ...stored(), access_token_expires_at: 'soon' }],
    ['has a blank access token', { ...stored(), access_token: ' ' }],
    ['has an empty renewal token', { ...stored(), refresh_token: '' }],
  ])('names the login for its own profile when it %s', async (_name, damaged) => {
    const sign_ins = { default: stored(), work: damaged };
    await writeFile(signInFilePath(), JSON.stringify({ version: 1, sign_ins }));
    const session = new TyxterSignInSession({ profile: 'work', fetch: api().fetchImpl });
    await expect(session.credential()).rejects.toMatchObject({
      code: 'credentials_missing',
      message: expect.stringContaining('login --profile work'),
    });
  });

  it('names the login for its own profile and environment when it is damaged', async () => {
    const session = new TyxterSignInSession({ profile: 'work', fetch: api().fetchImpl });
    const work = { access_token: 'tyxter_at_sandbox_secret' };
    await writeFile(signInFilePath(), JSON.stringify({ version: 1, sign_ins: { work } }));
    await expect(session.credential()).rejects.toThrow('login --sandbox --profile work');
    await writeFile(signInFilePath(), '{oops');
    await expect(session.credential()).rejects.toThrow('login --profile work');
  });

  it('stays the sign-in of one profile while it is renewed', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }), 'sandbox');
    await writeSignIn(stored({ access_token: 'production' }));
    vi.stubEnv('TYXTER_PROFILE', 'sandbox');
    const { fetchImpl, requests } = api();
    const sent = new Tyxter({ fetch: fetchImpl }).account.retrieve();
    vi.stubEnv('TYXTER_PROFILE', '');
    await sent;
    expect(requests[0]?.authorization).toBe('Bearer access-2');
  });

  // A computer that slept, or a stopped process, resumes in the middle of its work.
  it.each<[string, (login: () => Promise<void>) => (real: Files) => Partial<Files>]>([
    [
      'before it reserved space',
      (login) => (real) => ({
        writeFile: async (path, data, options) => {
          if (String(path).endsWith('.tmp')) await login();
          return real.writeFile(path, data, options);
        },
      }),
    ],
    [
      'before it wrote what it saves',
      (login) => (real) => ({
        open: async (...args) => {
          await login();
          return real.open(...args);
        },
      }),
    ],
    [
      'after the file could not be replaced',
      (login) => () => ({
        rename: async () => {
          await login();
          throw failure('EBUSY');
        },
      }),
    ],
  ])('does not undo a login stored while this process was paused %s', async (_name, pausing) => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    let paused = false;
    stubFiles(
      pausing(async () => {
        if (paused) return;
        paused = true;
        await takeOver(() =>
          writeSignIn(stored({ access_token: 'later-login', refresh_token: 'later' })),
        );
      }),
    );
    const session = new TyxterSignInSession({ fetch: api().fetchImpl });
    await expect(session.credential()).rejects.toMatchObject({ code: 'sign_in_changed' });
    expect(paused).toBe(true);
    expect(await readSignIn()).toMatchObject({ access_token: 'later-login' });
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it('does not send a renewal token again that another process spent meanwhile', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewals } = api();
    let paused = false;
    const session = new TyxterSignInSession({
      fetch: async (input, init) => {
        const answer = await fetchImpl(input, init);
        if (paused) return answer;
        paused = true;
        await takeOver(() => new TyxterSignInSession({ fetch: fetchImpl }).credential());
        throw new TypeError('fetch failed');
      },
    });
    expect((await session.credential()).accessToken).toBe('access-3');
    expect(renewals).toHaveLength(2);
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-3' });
  });

  it('keeps a renewal it received when the lock was lost before it was saved', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const { fetchImpl, renewals } = api();
    const session = new TyxterSignInSession({
      fetch: async (input, init) => {
        const answer = await fetchImpl(input, init);
        await takeOver(() => writeSignIn(stored({ access_token: 'work' }), 'work'));
        return answer;
      },
    });
    expect((await session.credential()).accessToken).toBe('access-2');
    // Sent again after a minute, the spent token would end the sign-in.
    expect(renewals).toHaveLength(1);
    expect(await readSignIn()).toMatchObject({ refresh_token: 'renew-2' });
    expect(await readSignIn('work')).toMatchObject({ access_token: 'work' });
  });

  it.each([
    ['logout', null],
    ['login', stored({ access_token: 'older-login' })],
  ])('is not undone by an older %s that was paused', async (_name, older) => {
    await writeSignIn(stored());
    let paused = false;
    stubFiles((real) => ({
      open: async (...args) => {
        if (!paused) {
          paused = true;
          await takeOver(() => writeSignIn(stored({ access_token: 'newer-login' })));
        }
        return real.open(...args);
      },
    }));
    await writeSignIn(older);
    expect(await readSignIn()).toMatchObject({ access_token: 'newer-login' });
  });

  it('is not stored where other users would read it', async () => {
    await writeFile(signInFilePath(), '');
    await chmod(signInFilePath(), 0o644);
    stubFiles(() => ({
      rename: async () => {
        throw failure('EBUSY');
      },
      chmod: async () => {
        throw failure('EPERM');
      },
    }));
    await expect(writeSignIn(stored())).rejects.toMatchObject({
      code: 'sign_in_not_saved',
      message: expect.stringContaining('TYXTER_CONFIG_DIR'),
    });
    expect(await readFile(signInFilePath(), 'utf8')).toBe('');
  });

  // As after `sudo tyxter login`.
  it('says so when another user owns its file or its lock', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const lock = `${signInFilePath()}.lock`;
    let unreadable = signInFilePath();
    stubFiles((real) => ({
      readFile: (async (...args: Parameters<Files['readFile']>) => {
        if (args[0] === unreadable) throw failure('EACCES');
        return real.readFile(...args);
      }) as Files['readFile'],
    }));
    const session = new TyxterSignInSession({ fetch: api().fetchImpl });
    await expect(session.credential()).rejects.toMatchObject({
      code: 'credentials_missing',
      message: expect.stringContaining(unreadable),
    });
    unreadable = lock;
    await writeFile(lock, '1@host@id');
    const old = new Date(Date.now() - 60_000);
    await utimes(lock, old, old);
    await expect(session.credential()).rejects.toMatchObject({ code: 'sign_in_not_saved' });
  });

  it('is removed from the profile selected when the logout began', async () => {
    await writeSignIn(stored(), 'work');
    await writeSignIn(stored());
    vi.stubEnv('TYXTER_PROFILE', 'work');
    const removed = writeSignIn(null);
    vi.stubEnv('TYXTER_PROFILE', '');
    await removed;
    expect(await readSignIn('work')).toBeNull();
    expect(await readSignIn()).not.toBeNull();
  });

  it('counts the time an answer took against the life of its token', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const started = Date.now();
    await new TyxterSignInSession({ fetch: api({ delayMs: 120 }).fetchImpl }).credential();
    const ends = Date.parse((await readSignIn())?.access_token_expires_at ?? '');
    expect(ends - started - 3_600_000).toBeLessThan(80);
  });

  it('gives an abandoned lock to one of many waiters, never two at once', async () => {
    await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
    const dead = `${spawnSync(process.execPath, ['--version']).pid}@${hostname()}@left`;
    let inside = 0;
    let most = 0;
    for (let round = 0; round < 5; round += 1) {
      await writeSignIn(stored({ access_token_expires_at: inMinutes(-5) }));
      await writeFile(`${signInFilePath()}.lock`, dead);
      const { fetchImpl } = api({ delayMs: 3 });
      const waiting = Array.from({ length: 8 }, () =>
        new TyxterSignInSession({
          fetch: async (input, init) => {
            inside += 1;
            most = Math.max(most, inside);
            const answer = await fetchImpl(input, init);
            inside -= 1;
            return answer;
          },
        }).credential(),
      );
      await Promise.all(waiting);
    }
    expect(most).toBe(1);
    expect(await readdir(directory)).toEqual(['credentials.json']);
  });

  it('is not overwritten when a newer Tyxter wrote it', async () => {
    const newer = JSON.stringify({ version: 2, sign_ins: [] });
    await writeFile(signInFilePath(), newer);
    await expect(writeSignIn(stored())).rejects.toMatchObject({
      code: 'credentials_from_newer_version',
    });
    expect(await readFile(signInFilePath(), 'utf8')).toBe(newer);
  });
});
