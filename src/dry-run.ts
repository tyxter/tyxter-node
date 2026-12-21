import type { ClientResources } from './client.js';
import type { DryRunVerdict } from './contracts.js';

/**
 * The request header that asks for a dry run. The API reads its name in any
 * letter case and its value as `true` or `false`.
 */
export const DRY_RUN_HEADER = 'tyxter-dry-run';

/**
 * Refuses a `dryRun` option that is not `true`, `false` or `undefined` before
 * any request: a JavaScript caller's `'false'` must never turn into a write.
 */
export function assertDryRunOption(value: unknown, where: string): void {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new TypeError(`${where} must be true or false; received ${typeof value}.`);
  }
}

/** Whether an answer is a dry-run verdict rather than the write's own result. */
export function isDryRunVerdict(value: unknown): value is DryRunVerdict {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { object?: unknown }).object === 'dry_run'
  );
}

/**
 * Prints one `console.warn` for a write the API ran as a dry run although the
 * request did not ask for one: a verdict with a `dry_run_reason`. The text
 * carries the verdict's `operation` and `notice` and nothing else from the
 * call: no key, no request, no other field of the answer; a verdict whose
 * reason comes without a `notice` gets a fixed sentence instead. A `console`
 * that is missing or throws is ignored, so the warning never changes the
 * result.
 */
export function warnUnrequestedDryRun(verdict: DryRunVerdict): void {
  try {
    const operation = typeof verdict.operation === 'string' ? verdict.operation : 'a write';
    const notice =
      typeof verdict.notice === 'string' ? verdict.notice : 'Nothing was sent or changed.';
    const sink = (globalThis as { console?: { warn?: unknown } }).console;
    const warn = sink?.warn;
    if (typeof warn !== 'function') return;
    (warn as (message: string) => void).call(
      sink,
      `Tyxter: the API answered ${operation} with a dry-run verdict, although this client ` +
        `did not ask for a dry run. ${notice} (Shown once per client.)`,
    );
  } catch {
    // A failing console must not fail a call that already has its answer.
  }
}

/**
 * Thrown when the SDK asked for a dry run (`Tyxter-Dry-Run: true`) and the API
 * answered with success but without a dry-run verdict. An API that does not
 * know the header carries the write out, so the write may have been performed:
 * the API's answer is in `body`. Nothing further is sent (`media.upload`
 * uploads no bytes).
 */
export class DryRunNotHonoredError extends Error {
  readonly status: number;
  readonly method: string;
  readonly path: string;
  /** The API's answer, which is not a dry-run verdict. */
  readonly body: unknown;

  constructor(method: string, path: string, status: number, body: unknown) {
    super(
      `The API answered the dry run ${method} ${path} with ${status} and no dry-run verdict: ` +
        'it did not honor the Tyxter-Dry-Run header, and the write may have been performed.',
    );
    this.name = 'DryRunNotHonoredError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.body = body;
  }
}

/** Whether `headers` ask for a dry run, whatever the letter case of the name. */
export function asksForDryRun(headers: Record<string, string>): boolean {
  return Object.entries(headers).some(
    ([name, value]) => name.toLowerCase() === DRY_RUN_HEADER && value === 'true',
  );
}

/**
 * Which members of each client resource write: every method whose request is
 * not a `GET`, by resource and, for nested groups (`billing.plans`), by
 * group. A client built with `dryRun: true` types these as resolving to a
 * `DryRunVerdict`; every other member keeps its type. `dry-run-client.test.ts`
 * calls every member of every resource and fails when this map disagrees with
 * the requests they send.
 */
export const DRY_RUN_WRITES = {
  agenticPayments: {
    createAuthorization: true,
    revokeAuthorization: true,
    createPayment: true,
    cancelPayment: true,
  },
  messages: {
    create: true,
    sendText: true,
    sendTemplate: true,
    sendMedia: true,
    sendInteractive: true,
    sendFlow: true,
    requestTranscription: true,
    retryTranscription: true,
    cancel: true,
    typing: true,
  },
  whatsapp: {
    sendText: true,
    sendMedia: true,
    sendAudioFromText: true,
    sendTemplate: true,
    sendInteractive: true,
    sendFlow: true,
  },
  instagram: {
    sendText: true,
    sendMedia: true,
  },
  whatsappChannels: {
    publishText: true,
    publishMedia: true,
  },
  apiKeys: {
    create: true,
    rename: true,
    revoke: true,
    rotate: true,
  },
  aiAgents: {
    create: true,
    update: true,
    delete: true,
    complete: true,
  },
  audiences: {
    create: true,
    update: true,
    delete: true,
  },
  automations: {
    create: true,
    update: true,
    delete: true,
    createVersion: true,
    publish: true,
    pause: true,
    resume: true,
    createRun: true,
    cancelRun: true,
    invokeWebhook: true,
    rotateWebhookSecret: true,
  },
  batches: {
    create: true,
    pause: true,
    resume: true,
    cancel: true,
  },
  billing: {
    subscribePlan: true,
    changePlan: true,
    cancelPlan: true,
    payPlanInvoice: true,
    purchasePackage: true,
    createPaymentMethodSetupIntent: true,
    savePaymentMethod: true,
    setDefaultPaymentMethod: true,
    deletePaymentMethod: true,
    updateAutoTopupConfig: true,
    packages: {
      purchase: true,
    },
    paymentMethods: {
      createSetupIntent: true,
      save: true,
      setDefault: true,
      delete: true,
    },
    autoTopup: {
      update: true,
    },
    plans: {
      subscribe: true,
      change: true,
      cancel: true,
    },
  },
  contacts: {
    optIn: true,
    optOut: true,
    bulkImport: true,
    export: true,
    erase: true,
  },
  dataRetention: {
    update: true,
  },
  feedback: {
    create: true,
    reply: true,
  },
  flows: {
    create: true,
    publish: true,
  },
  groups: {
    createEligibilityCheck: true,
    create: true,
    delete: true,
    resetInviteLink: true,
  },
  llm: {
    upsertRoute: true,
    updateRoute: true,
    deleteRoute: true,
    complete: true,
  },
  media: {
    createUpload: true,
    completeUpload: true,
    delete: true,
    upload: true,
  },
  metaSignupSessions: {
    create: true,
  },
  payments: {
    create: true,
    cancel: true,
    requestApproval: true,
  },
  phoneNumbers: {
    requestMetaDiagnostics: true,
    provision: true,
    createOrder: true,
    connect: true,
    importSalvy: true,
    completeSalvyRegistration: true,
    disconnect: true,
    convertToByon: true,
    release: true,
    cancelRenewal: true,
    disconnectFromMeta: true,
    transfer: true,
  },
  projects: {
    create: true,
  },
  providerCredentialSetupSessions: {
    create: true,
  },
  providerConnections: {
    registerSalvy: true,
    rotateSalvy: true,
    refreshSalvyDiscovery: true,
    exchangeMetaOAuthCode: true,
    completeMetaRegistration: true,
    delete: true,
    meta: {
      exchangeOAuth: true,
      completeRegistration: true,
    },
    salvy: {
      register: true,
      rotate: true,
      refreshDiscovery: true,
    },
  },
  templates: {
    create: true,
    generate: true,
    update: true,
    submit: true,
    duplicate: true,
    estimateCost: true,
    delete: true,
  },
  webhookEndpoints: {
    create: true,
    update: true,
    rotateSigningSecret: true,
    test: true,
    delete: true,
  },
  webhookEvents: {
    createListenSession: true,
    disableListenSession: true,
    resend: true,
    bulkResend: true,
  },
  sandbox: {
    inboundMessages: {
      create: true,
    },
    messageEchoes: {
      create: true,
    },
    templates: {
      setStatus: true,
    },
    payments: {
      setStatus: true,
    },
    llm: {
      setFailure: true,
    },
    groups: {
      simulateParticipant: true,
    },
  },
} as const satisfies DryRunSpec<ClientResources>;

export type DryRunWrites = typeof DRY_RUN_WRITES;

type DryRunSpec<R> = {
  readonly [K in keyof R]?: R[K] extends (...args: never[]) => unknown ? true : DryRunSpec<R[K]>;
};

/** A write method of a dry-run client: the same parameters, resolving to the verdict. */
type DryRunWrite<F> = F extends (...args: infer A) => Promise<unknown>
  ? (...args: A) => Promise<DryRunVerdict>
  : F;

/**
 * Resource `R` as a dry-run client types it: the members `S` names as writes
 * resolve to a `DryRunVerdict`, groups `S` names are mapped the same way, and
 * every other member is unchanged. An overloaded write keeps its last (widest)
 * parameter list.
 */
export type DryRunView<R, S> = [S] extends [never]
  ? R
  : {
      [K in keyof R]: K extends keyof S
        ? S[K] extends true
          ? DryRunWrite<R[K]>
          : DryRunView<R[K], S[K]>
        : R[K];
    };
