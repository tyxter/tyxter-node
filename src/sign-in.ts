/**
 * The sign-in `tyxter login` stores on a computer, shared by the Tyxter CLI and
 * the SDKs. This module owns the file: where it is, its shape, who may write it
 * and when its access token is renewed.
 */

/** One stored sign-in. Unknown fields are kept when the file is rewritten. */
export interface TyxterSignIn {
  /** The only API these tokens may be sent to. */
  api_url: string;
  access_token: string;
  /** ISO 8601. */
  access_token_expires_at: string;
  refresh_token: string;
  /** Set when a login is stored and kept by its renewals, so two logins are never confused. */
  connection_id?: string;
  [field: string]: unknown;
}

interface SignInFile {
  version: 1;
  sign_ins: Record<string, TyxterSignIn>;
}

/** An access token and the login it belongs to. */
export interface TyxterSignInCredential {
  readonly accessToken: string;
  readonly apiUrl: string;
  readonly connectionId?: string;
}

export interface TyxterSignInOptions {
  /** Which stored sign-in to use. `TYXTER_PROFILE`, or `default`, when omitted. */
  profile?: string;
  fetch?: typeof fetch;
}

type Runtime = typeof globalThis & { process?: NodeJS.Process };

export const SIGN_IN_CLIENT_ID = 'tyxter-cli';
/** Renew this long before the token ends, so a limit or an outage can pass unnoticed. */
const RENEW_BEFORE_MS = 5 * 60_000;
const RENEW_TIMEOUT_MS = 10_000;
/** Longer than a renewal can take: whoever holds an older lock is not coming back. */
const LOCK_STALE_MS = 2 * RENEW_TIMEOUT_MS + 5_000;
/** Longer than clearing an abandoned lock can take. */
const CLEARING_STALE_MS = 5_000;
const REPLACE_ATTEMPTS = 10;
const READ_ATTEMPTS = 5;
/** Why a file cannot be saved, as opposed to a broken one. */
const UNWRITABLE = ['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EDQUOT'];

/** The request needs a person: there is no usable credential on this computer. */
export class TyxterSignInError extends Error {
  readonly code:
    | 'credentials_missing'
    | 'credentials_from_newer_version'
    | 'sign_in_ended'
    | 'sign_in_not_saved'
    /** The API could not renew it now. The same call can work later. */
    | 'sign_in_not_renewed'
    /** Another login took its place while a request was on its way. The new one did not get it. */
    | 'sign_in_changed'
    /** The request goes to another API than the one it was made for. Nothing was sent. */
    | 'sign_in_for_another_api';

  constructor(code: TyxterSignInError['code'], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TyxterSignInError';
    this.code = code;
  }
}

/** Empty in browsers. This package runs in customer code, so it has no configuration module. */
export function sdkEnvironment(): Record<string, string | undefined> {
  return (globalThis as Runtime).process?.env ?? {};
}

/** Loaded on use and never imported, so browser and edge bundles do not see Node modules. */
function node() {
  const load = (globalThis as Runtime).process?.getBuiltinModule;
  const fs = load?.('node:fs/promises');
  const os = load?.('node:os');
  const path = load?.('node:path');
  // Some edge runtimes have the function but not these modules.
  if (!fs || !os || !path) {
    throw new TyxterSignInError(
      'credentials_missing',
      'No API key. Pass apiKey or set TYXTER_API_KEY; a stored sign-in needs Node 20.16 or newer.',
    );
  }
  return { fs, os, path };
}

/** A container may run as a user without one. */
function homeDirectory(): string {
  try {
    return node().os.homedir();
  } catch (error) {
    if (error instanceof TyxterSignInError) throw error;
    throw new TyxterSignInError(
      'credentials_missing',
      'No API key. Pass apiKey or set TYXTER_API_KEY; this user has no home directory for a stored sign-in.',
      { cause: error },
    );
  }
}

export function signInProfile(profile?: string): string {
  return profile || sdkEnvironment().TYXTER_PROFILE || 'default';
}

/** `TYXTER_CONFIG_DIR`, else the user's configuration directory on this system. */
export function signInFilePath(): string {
  const { os, path } = node();
  const env = sdkEnvironment();
  const directory =
    env.TYXTER_CONFIG_DIR ||
    (os.platform() === 'win32' && env.APPDATA
      ? path.join(env.APPDATA, 'Tyxter')
      : path.join(env.XDG_CONFIG_HOME || path.join(homeDirectory(), '.config'), 'tyxter'));
  return path.join(directory, 'credentials.json');
}

/** The login that repairs exactly this sign-in, in a shell without this process's variables. */
function loginCommand(profile: string, accessToken?: unknown): string {
  const quoted = (value: string) =>
    /^[\w./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
  const kind = /^tyxter_at_(sandbox|live)_/.exec(String(accessToken))?.[1] ?? profile;
  const sandbox = kind === 'sandbox';
  const directory = sdkEnvironment().TYXTER_CONFIG_DIR;
  return [
    'npx @tyxter/cli login',
    ...(sandbox ? ['--sandbox'] : []),
    // Without a name, the CLI stores a login under its environment.
    ...(profile === (sandbox ? 'sandbox' : 'default') ? [] : ['--profile', quoted(profile)]),
    ...(directory ? ['--config-dir', quoted(directory)] : []),
  ].join(' ');
}

function errno(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

function damaged(file: string, profile: string, accessToken?: unknown): TyxterSignInError {
  return new TyxterSignInError(
    'credentials_missing',
    `The Tyxter sign-in stored in ${file} is damaged. Run \`${loginCommand(profile, accessToken)}\` again.`,
  );
}

/** `replace` starts over from a damaged file, which only a new login may do. */
async function readFile(file: string, profile: string, replace = false): Promise<SignInFile> {
  let parsed: Partial<SignInFile> | null = null;
  for (let attempt = 1; ; attempt += 1) {
    try {
      parsed = JSON.parse(await node().fs.readFile(file, 'utf8')) as Partial<SignInFile> | null;
      break;
    } catch (error) {
      if (errno(error) === 'ENOENT') return { version: 1, sign_ins: {} };
      if (!(error instanceof SyntaxError)) {
        throw new TyxterSignInError(
          'credentials_missing',
          `The Tyxter sign-in in ${file} cannot be read (${errno(error)}). Give this user access to the file, or set TYXTER_API_KEY.`,
          { cause: error },
        );
      }
      // A file that can only be written in place is incomplete for a moment.
      if (attempt === READ_ATTEMPTS) break;
      await pause();
    }
  }
  if (parsed?.version === 1 && typeof parsed.sign_ins === 'object' && parsed.sign_ins) {
    return parsed as SignInFile;
  }
  // A newer Tyxter wrote it. Its sign-ins still work there, so it is never replaced.
  if (typeof parsed?.version === 'number' && parsed.version > 1) {
    throw new TyxterSignInError(
      'credentials_from_newer_version',
      `A newer version of Tyxter wrote ${file}. Update Tyxter to use its sign-in.`,
    );
  }
  if (replace) return { version: 1, sign_ins: {} };
  throw damaged(file, profile);
}

/** A token or address that is there: an empty one would only fail later, without the command. */
const filled = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

async function readProfile(file: string, profile: string): Promise<TyxterSignIn | null> {
  const signIn: Partial<TyxterSignIn> | null | undefined = (await readFile(file, profile)).sign_ins[
    profile
  ];
  if (signIn === undefined) return null;
  const whole =
    filled(signIn?.api_url) &&
    URL.canParse(signIn.api_url) &&
    filled(signIn.access_token) &&
    filled(signIn.refresh_token) &&
    !Number.isNaN(Date.parse(String(signIn.access_token_expires_at)));
  if (!whole) throw damaged(file, profile, signIn?.access_token);
  return signIn as TyxterSignIn;
}

/** Named after the lock it was written under, so whoever clears that lock can clear it. */
function draftPath(file: string, id: string): string {
  return `${file}.${id}.tmp`;
}

/**
 * Finds out before a renewal whether its result can be saved: a spent renewal
 * token left on disk ends the sign-in at its next use. The draft it leaves
 * already holds more space than the new content needs.
 */
async function reserveDraft(file: string, id: string): Promise<void> {
  const { fs } = node();
  const current = await fs.stat(file).catch((error: unknown) => {
    if (errno(error) === 'ENOENT') return null;
    throw error;
  });
  if (current) {
    await fs.access(file, fs.constants.W_OK);
    // A file mounted by itself keeps the old one when the host replaces it, so
    // what is read here is out of date.
    if (current.nlink === 0) throw Object.assign(new Error('Replaced file'), { code: 'EROFS' });
  }
  const space = ' '.repeat((current?.size ?? 0) + 8_192);
  await fs.writeFile(draftPath(file, id), space, { mode: 0o600, flag: 'wx' });
}

/** Writes over a file that must still exist, and gives up its space only at the end. */
async function overwrite(path: string, text: string, held: Held): Promise<void> {
  const bytes = new TextEncoder().encode(text);
  const file = await node().fs.open(path, 'r+');
  try {
    await held.check();
    await file.writeFile(bytes);
    await held.check();
    await file.truncate(bytes.length);
  } finally {
    await file.close();
  }
}

/** Replaces the file in one step, readable by this user only. `login` stores a new one. */
async function save(file: string, held: Held, content: SignInFile, login: boolean): Promise<void> {
  const { fs } = node();
  const draft = draftPath(file, held.id);
  const text = `${JSON.stringify(content, null, 2)}\n`;
  await overwrite(draft, text, held);
  for (let attempt = 1; ; attempt += 1) {
    await held.check();
    try {
      await fs.rename(draft, file);
      return;
    } catch (error) {
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(errno(error) ?? '')) throw error;
      // On Windows another program can hold the file for a moment. Elsewhere busy
      // means it is mounted by itself, and waiting only risks losing the content.
      const mounted = errno(error) === 'EBUSY' && node().os.platform() !== 'win32';
      if (mounted || attempt === REPLACE_ATTEMPTS) break;
      await pause();
    }
  }
  // A file mounted by itself into a container cannot be replaced, only written.
  // Writing keeps its permissions, so close them first.
  await fs.chmod(file, 0o600).catch(() => {});
  // A renewal goes where the tokens it replaces could already be read. A login must not.
  if (login && node().os.platform() !== 'win32' && ((await fs.stat(file)).mode & 0o077) !== 0) {
    throw new TyxterSignInError(
      'sign_in_not_saved',
      `Other users can read ${file}, and its permissions cannot be changed here. Store the sign-in somewhere else with TYXTER_CONFIG_DIR.`,
    );
  }
  await overwrite(file, text, held);
}

function pause(ms = 50): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Short, because every waiter takes the lock in turn, and uneven, so they do not collide. */
const nextTurn = () => pause(5 + Math.random() * 10);

/** Whether the lock's holder died. Another machine or container counts as alive. */
function holderDied(holder: string): boolean {
  const [pid, host] = holder.split('@');
  if (host !== node().os.hostname() || !/^[1-9]\d*$/.test(pid ?? '')) return false;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return errno(error) === 'ESRCH';
  }
}

/**
 * Clears the lock and the draft of a holder that is gone. One process at a time
 * may do that, and it looks again first: the lock may already be somebody else's.
 */
async function clearLock(file: string, lock: string, holder: string): Promise<void> {
  const { fs } = node();
  const clearing = `${lock}.clearing`;
  try {
    await fs.writeFile(clearing, '', { flag: 'wx' });
  } catch (error) {
    if (errno(error) !== 'EEXIST') throw error;
    const since = await fs.stat(clearing).then(
      (stat) => stat.mtimeMs,
      () => null,
    );
    if (since !== null && Date.now() - since > CLEARING_STALE_MS) {
      await fs.rm(clearing, { force: true });
    } else {
      await nextTurn();
    }
    return;
  }
  try {
    const id = holder.split('@')[2];
    if (id) await fs.rm(draftPath(file, id), { force: true });
    if ((await fs.readFile(lock, 'utf8').catch(() => null)) !== holder) return;
    await fs.rm(lock, { force: true });
  } finally {
    await fs.rm(clearing, { force: true });
  }
}

/** The lock was taken from this process after a long pause, such as a computer that slept. */
class LockLost extends Error {}

/** A lock this process took. `check` comes before every step that cannot be undone. */
interface Held {
  readonly id: string;
  readonly check: () => Promise<void>;
}

/** Runs `work` while no other process changes the file, from the start again if the lock is lost. */
async function locked<T>(file: string, work: (held: Held) => Promise<T>): Promise<T> {
  const { fs } = node();
  const lock = `${file}.lock`;
  for (;;) {
    const { id, mine } = await acquire(file, lock);
    const isMine = async () => (await fs.readFile(lock, 'utf8').catch(() => null)) === mine;
    const check = async () => {
      if (!(await isMine())) throw new LockLost();
    };
    try {
      return await work({ id, check });
    } catch (error) {
      // Whoever took the lock removed the draft too, so a missing one says the same.
      if (!(error instanceof LockLost) && (errno(error) !== 'ENOENT' || (await isMine()))) {
        throw error;
      }
    } finally {
      await fs.rm(draftPath(file, id), { force: true });
      if (await isMine()) await fs.rm(lock, { force: true });
    }
  }
}

async function acquire(file: string, lock: string): Promise<{ id: string; mine: string }> {
  const { fs, os, path } = node();
  const id = crypto.randomUUID();
  const mine = `${process.pid}@${os.hostname()}@${id}`;
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  for (;;) {
    try {
      await fs.writeFile(lock, mine, { flag: 'wx' });
      return { id, mine };
    } catch (error) {
      if (errno(error) !== 'EEXIST') {
        // A full disk creates the file and then fails to fill it.
        await fs.rm(lock, { force: true }).catch(() => {});
        throw error;
      }
      // The lock can change hands between these reads. In this order that makes it look
      // newer than it is, never older.
      const holder = await fs
        .readFile(lock, 'utf8')
        .catch((unread: unknown) => (errno(unread) === 'ENOENT' ? '' : null));
      const since = await fs.stat(lock).then(
        (stat) => stat.mtimeMs,
        () => null,
      );
      const stale = since !== null && Date.now() - since > LOCK_STALE_MS;
      // Another user's lock: it cannot be told apart from the next one, so it is not cleared.
      if (stale && holder === null) throw Object.assign(new Error(lock), { code: 'EACCES' });
      if (holder !== null && (stale || holderDied(holder))) {
        await clearLock(file, lock, holder);
      } else {
        await nextTurn();
      }
    }
  }
}

export async function readSignIn(profile?: string): Promise<TyxterSignIn | null> {
  return readProfile(signInFilePath(), signInProfile(profile));
}

/**
 * Stores a sign-in, or removes it with `null`. Other profiles keep theirs.
 * @public The Tyxter CLI calls it; no code in this repository does.
 */
export async function writeSignIn(signIn: TyxterSignIn | null, profile?: string): Promise<void> {
  const file = signInFilePath();
  const name = signInProfile(profile);
  let replaces: { login: string | undefined } | null = null;
  await locked(file, async (held) => {
    const content = await readFile(file, name, true);
    const login = content.sign_ins[name]?.connection_id;
    // Started again after a pause: a login or logout that came meanwhile is the newer one.
    if (replaces && replaces.login !== login) return;
    replaces = { login };
    const { [name]: _replaced, ...others } = content.sign_ins;
    const sign_ins = signIn
      ? { ...others, [name]: { ...signIn, connection_id: crypto.randomUUID() } }
      : others;
    await reserveDraft(file, held.id);
    await save(file, held, { ...content, sign_ins }, signIn !== null);
  });
}

function ended(profile: string, accessToken?: string, cause?: unknown): TyxterSignInError {
  return new TyxterSignInError(
    'sign_in_ended',
    `Your Tyxter sign-in on this computer has ended. Run \`${loginCommand(profile, accessToken)}\` and try again.`,
    cause === undefined ? undefined : { cause },
  );
}

/** One stored sign-in as a source of access tokens, renewed when needed. */
export class TyxterSignInSession {
  private renewing: Promise<TyxterSignIn> | null = null;
  private readonly profile: string;
  private readonly fetch: typeof fetch | undefined;

  /** The profile is read here, so a later change of TYXTER_PROFILE mixes no two logins. */
  constructor(options: TyxterSignInOptions = {}) {
    this.profile = signInProfile(options.profile);
    this.fetch = options.fetch;
  }

  /**
   * `refused` is what the API just refused: its token is not returned again, nor is
   * another login's, which may be for another project.
   */
  async credential(refused?: TyxterSignInCredential): Promise<TyxterSignInCredential> {
    const token = refused?.accessToken;
    let signIn = await this.read();
    const login = refused ? refused.connectionId : signIn.connection_id;
    while (!usable(signIn, token)) {
      this.renewing ??= this.renew(token).finally(() => {
        this.renewing = null;
      });
      signIn = await this.renewing;
      // A renewal that somebody else asked for may settle for the refused token.
      if (signIn.access_token !== token) break;
    }
    if (signIn.connection_id !== login) {
      throw new TyxterSignInError(
        'sign_in_changed',
        'Another Tyxter login on this computer took the place of the one this request was for. It was not sent to the new one.',
      );
    }
    return {
      accessToken: signIn.access_token,
      apiUrl: signIn.api_url,
      connectionId: signIn.connection_id,
    };
  }

  /** What to tell when the API refuses a renewed token too. */
  ended({ accessToken }: TyxterSignInCredential, cause: unknown): TyxterSignInError {
    return ended(this.profile, accessToken, cause);
  }

  private async read(): Promise<TyxterSignIn> {
    const signIn = await readSignIn(this.profile);
    if (signIn) return signIn;
    throw new TyxterSignInError(
      'credentials_missing',
      `No Tyxter credentials. Run \`${loginCommand(this.profile)}\` on your computer, or set TYXTER_API_KEY on a server.`,
    );
  }

  private async renew(refused: string | undefined): Promise<TyxterSignIn> {
    const { profile } = this;
    const file = signInFilePath();
    let spent = false;
    /** What a renewal gave, kept if the lock was lost before it was saved. */
    let received: { for: string; renewed: TyxterSignIn } | null = null;
    try {
      return await locked(file, async (held) => {
        spent = false;
        const current = await readProfile(file, profile);
        if (!current) throw ended(profile);
        // Another process renewed it while this one waited.
        if (usable(current, refused)) return current;
        await reserveDraft(file, held.id);
        spent = true;
        if (received?.for !== current.refresh_token) {
          const renewed = await this.requestRenewal(current, held).catch((error: unknown) => {
            // The API could not renew it now. What is left of the current one still works.
            const over = !(error instanceof TyxterSignInError) || error.code === 'sign_in_ended';
            if (over || current.access_token === refused || remainingMs(current) <= 0) throw error;
            return current;
          });
          if (renewed === current) return current;
          received = { for: current.refresh_token, renewed };
        }
        const { renewed } = received;
        // Read again: only this profile changed here, and a login or logout that
        // happened meanwhile wins.
        const latest = await readFile(file, profile);
        if (latest.sign_ins[profile]?.refresh_token === current.refresh_token) {
          const sign_ins = { ...latest.sign_ins, [profile]: renewed };
          await save(file, held, { ...latest, sign_ins }, false);
        }
        return renewed;
      });
    } catch (error) {
      if (spent || !UNWRITABLE.includes(errno(error) ?? '')) throw error;
      const current = await this.read();
      if (current.access_token !== refused && remainingMs(current) > 0) return current;
      throw new TyxterSignInError(
        'sign_in_not_saved',
        `The Tyxter sign-in must be renewed, but ${file} cannot be saved here. Run any Tyxter command outside this sandbox or container, or set TYXTER_API_KEY.`,
      );
    }
  }

  private async requestRenewal(current: TyxterSignIn, held: Held): Promise<TyxterSignIn> {
    // Whoever took the lock spent this token, and the API ends a sign-in whose
    // spent token comes back late.
    await held.check();
    let answer = await this.sendRenewal(current).catch(() => null);
    // An answer can get lost after the API renewed. It accepts the same token
    // again for a minute, so ask once more now rather than leave it spent.
    if (!answer || answer.status >= 500 || (answer.ok && !answer.pair)) {
      await held.check();
      answer = await this.sendRenewal(current).catch((cause: unknown) => {
        throw new TyxterSignInError(
          'sign_in_not_renewed',
          `Could not reach ${new URL(current.api_url).origin} to renew the Tyxter sign-in. Try again.`,
          { cause },
        );
      });
    }
    if (answer.ended) throw ended(this.profile, current.access_token);
    if (!answer.pair) {
      throw new TyxterSignInError(
        'sign_in_not_renewed',
        `Could not renew the Tyxter sign-in (HTTP ${answer.status}). Try again.`,
      );
    }
    return { ...current, ...answer.pair };
  }

  private async sendRenewal(current: TyxterSignIn) {
    // The hour starts when the API answers, so count it from before that.
    const sentAt = Date.now();
    const response = await (this.fetch ?? fetch)(new URL('/oauth/token', current.api_url), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: SIGN_IN_CLIENT_ID,
        refresh_token: current.refresh_token,
      }).toString(),
      // A redirect would carry the renewal token to wherever it points.
      redirect: 'error',
      signal: AbortSignal.timeout(RENEW_TIMEOUT_MS),
    });
    const { status, ok } = response;
    // An answer that is cut off fails here, or leaves no whole pair below.
    const text = await response.text();
    let body: Partial<Record<'access_token' | 'refresh_token' | 'expires_in' | 'error', unknown>>;
    try {
      body = (JSON.parse(text) as typeof body | null) ?? {};
    } catch {
      body = {};
    }
    const { access_token, refresh_token, expires_in } = body;
    const pair =
      ok &&
      filled(access_token) &&
      filled(refresh_token) &&
      typeof expires_in === 'number' &&
      expires_in > 0
        ? {
            access_token,
            refresh_token,
            access_token_expires_at: new Date(sentAt + expires_in * 1000).toISOString(),
          }
        : null;
    return { status, ok, pair, ended: body.error === 'invalid_grant' };
  }
}

function remainingMs(signIn: TyxterSignIn): number {
  return Date.parse(signIn.access_token_expires_at) - Date.now();
}

function usable(signIn: TyxterSignIn, refused: string | undefined): boolean {
  return signIn.access_token !== refused && remainingMs(signIn) > RENEW_BEFORE_MS;
}
