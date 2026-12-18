import { sdkUserAgentHeaders } from './user-agent.js';
import type { CreateMessageRequest, MessageResponse } from './contracts.js';
import { parseApiError, TyxterApiError } from './api-error.js';
import {
  asksForDryRun,
  assertDryRunOption,
  DRY_RUN_HEADER,
  DryRunNotHonoredError,
  isDryRunVerdict,
  type DryRunView,
  type DryRunWrites,
} from './dry-run.js';
import { AccountResource } from './resources/account.js';
import { AgentApiKeyDeviceAuthorizationsResource } from './resources/agent-api-key-device-authorizations.js';
import { AgenticPaymentsResource } from './resources/agentic-payments.js';
import { ApiKeysResource } from './resources/api-keys.js';
import { AIAgentsResource } from './resources/ai-agents.js';
import { AudiencesResource } from './resources/audiences.js';
import { AutomationsResource } from './resources/automations.js';
import { BatchesResource } from './resources/batches.js';
import { BillingResource } from './resources/billing.js';
import {
  InstagramMessagesResource,
  WhatsAppChannelsResource,
  WhatsAppMessagesResource,
} from './resources/channel-messages.js';
import { ContactsResource } from './resources/contacts.js';
import { DataRetentionResource } from './resources/data-retention.js';
import { FeedbackResource } from './resources/feedback.js';
import { FiscalResource } from './resources/fiscal.js';
import { FlowsResource } from './resources/flows.js';
import { GroupsResource } from './resources/groups.js';
import { LLMResource } from './resources/llm.js';
import { MediaResource } from './resources/media.js';
import { MetaSignupSessionsResource } from './resources/meta-signup-sessions.js';
import { MessagesResource } from './resources/messages.js';
import { PaymentsResource } from './resources/payments.js';
import { PhoneNumbersResource } from './resources/phone-numbers.js';
import { ProjectsResource } from './resources/projects.js';
import { ProviderCredentialSetupSessionsResource } from './resources/provider-credential-setup-sessions.js';
import { ProviderConnectionsResource } from './resources/provider-connections.js';
import { SandboxResource } from './resources/sandbox.js';
import { TemplatesResource } from './resources/templates.js';
import { UsageResource } from './resources/usage.js';
import { UseCasesResource } from './resources/use-cases.js';
import { WebhookEndpointsResource } from './resources/webhook-endpoints.js';
import { WebhookEventsResource } from './resources/webhook-events.js';

export interface TyxterClientOptions<TDryRun extends boolean = false> {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  defaultTimeoutMs?: number;
  /**
   * Beta. `true` makes every write of this client a dry run: each `POST`,
   * `PATCH`, `PUT` and `DELETE` goes out with the `Tyxter-Dry-Run: true`
   * header, and its result is typed as a `DryRunVerdict`. Reads (`GET`) are
   * unchanged. A write the API cannot dry-run throws a `TyxterApiError` with
   * code `dry_run_unsupported`; it is never carried out. A success answer that
   * is not a verdict throws a `DryRunNotHonoredError`. A value other than
   * `true`, `false` or `undefined` throws a `TypeError`.
   */
  dryRun?: TDryRun;
}

export interface TyxterBootstrapOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  defaultTimeoutMs?: number;
}
export type FetchBody = NonNullable<Parameters<typeof fetch>[1]>['body'];

function createResources(http: HttpClient) {
  const messages = new MessagesResource(http);
  return {
    account: new AccountResource(http),
    agenticPayments: new AgenticPaymentsResource(http),
    messages,
    whatsapp: new WhatsAppMessagesResource(messages),
    instagram: new InstagramMessagesResource(messages),
    whatsappChannels: new WhatsAppChannelsResource(messages),
    apiKeys: new ApiKeysResource(http),
    aiAgents: new AIAgentsResource(http),
    audiences: new AudiencesResource(http),
    automations: new AutomationsResource(http),
    batches: new BatchesResource(http),
    billing: new BillingResource(http),
    contacts: new ContactsResource(http),
    dataRetention: new DataRetentionResource(http),
    feedback: new FeedbackResource(http),
    fiscal: new FiscalResource(http),
    flows: new FlowsResource(http),
    groups: new GroupsResource(http),
    llm: new LLMResource(http),
    media: new MediaResource(http),
    metaSignupSessions: new MetaSignupSessionsResource(http),
    payments: new PaymentsResource(http),
    phoneNumbers: new PhoneNumbersResource(http),
    projects: new ProjectsResource(http),
    providerCredentialSetupSessions: new ProviderCredentialSetupSessionsResource(http),
    providerConnections: new ProviderConnectionsResource(http),
    templates: new TemplatesResource(http),
    webhookEndpoints: new WebhookEndpointsResource(http),
    webhookEvents: new WebhookEventsResource(http),
    sandbox: new SandboxResource(http),
    usage: new UsageResource(http),
    useCases: new UseCasesResource(http),
  };
}

/** The resources of a client, as a client without `dryRun` types them. */
export type ClientResources = ReturnType<typeof createResources>;

/**
 * A client's resource `K`: unchanged without `dryRun`; with `dryRun: true`,
 * every write method of it resolves to a `DryRunVerdict` (see `DryRunView`).
 * A `dryRun` known only at run time (`boolean`) types it as either.
 */
type ClientResource<TDryRun extends boolean, K extends keyof ClientResources> = TDryRun extends true
  ? DryRunView<ClientResources[K], K extends keyof DryRunWrites ? DryRunWrites[K] : never>
  : ClientResources[K];

export class Tyxter<TDryRun extends boolean = false> {
  declare readonly account: ClientResource<TDryRun, 'account'>;
  declare readonly agenticPayments: ClientResource<TDryRun, 'agenticPayments'>;
  declare readonly messages: ClientResource<TDryRun, 'messages'>;
  declare readonly apiKeys: ClientResource<TDryRun, 'apiKeys'>;
  declare readonly aiAgents: ClientResource<TDryRun, 'aiAgents'>;
  declare readonly audiences: ClientResource<TDryRun, 'audiences'>;
  declare readonly automations: ClientResource<TDryRun, 'automations'>;
  declare readonly batches: ClientResource<TDryRun, 'batches'>;
  declare readonly billing: ClientResource<TDryRun, 'billing'>;
  declare readonly contacts: ClientResource<TDryRun, 'contacts'>;
  declare readonly dataRetention: ClientResource<TDryRun, 'dataRetention'>;
  declare readonly feedback: ClientResource<TDryRun, 'feedback'>;
  declare readonly fiscal: ClientResource<TDryRun, 'fiscal'>;
  declare readonly flows: ClientResource<TDryRun, 'flows'>;
  /** WhatsApp Business groups. */
  declare readonly groups: ClientResource<TDryRun, 'groups'>;
  declare readonly llm: ClientResource<TDryRun, 'llm'>;
  declare readonly media: ClientResource<TDryRun, 'media'>;
  declare readonly metaSignupSessions: ClientResource<TDryRun, 'metaSignupSessions'>;
  declare readonly payments: ClientResource<TDryRun, 'payments'>;
  declare readonly phoneNumbers: ClientResource<TDryRun, 'phoneNumbers'>;
  declare readonly projects: ClientResource<TDryRun, 'projects'>;
  declare readonly providerCredentialSetupSessions: ClientResource<
    TDryRun,
    'providerCredentialSetupSessions'
  >;
  declare readonly providerConnections: ClientResource<TDryRun, 'providerConnections'>;
  declare readonly templates: ClientResource<TDryRun, 'templates'>;
  declare readonly webhookEndpoints: ClientResource<TDryRun, 'webhookEndpoints'>;
  declare readonly webhookEvents: ClientResource<TDryRun, 'webhookEvents'>;
  declare readonly sandbox: ClientResource<TDryRun, 'sandbox'>;
  declare readonly usage: ClientResource<TDryRun, 'usage'>;
  declare readonly useCases: ClientResource<TDryRun, 'useCases'>;
  declare readonly whatsapp: ClientResource<TDryRun, 'whatsapp'>;
  declare readonly instagram: ClientResource<TDryRun, 'instagram'>;
  /** @deprecated Tyxter does not support WhatsApp Channel publishing. Calls are rejected by the API. */
  declare readonly whatsappChannels: ClientResource<TDryRun, 'whatsappChannels'>;

  constructor(private readonly options: TyxterClientOptions<TDryRun>) {
    assertDryRunOption(options.dryRun, 'new Tyxter({ dryRun })');
    const baseUrl = options.baseUrl ?? 'https://api.tyxter.com';
    const http = new HttpClient({
      apiKey: options.apiKey,
      baseUrl,
      fetchImpl: options.fetch ?? fetch,
      defaultTimeoutMs: options.defaultTimeoutMs ?? 30_000,
      ...(options.dryRun === true ? { dryRun: true } : {}),
    });
    Object.assign(this, createResources(http));
  }

  /**
   * Beta. A copy of this client, with the same options, whose every write is a
   * dry run: see `TyxterClientOptions.dryRun`. This client is unchanged.
   */
  withDryRun(): Tyxter<true> {
    return new Tyxter({ ...this.options, dryRun: true });
  }
}

export class TyxterBootstrap {
  readonly agentApiKeyDeviceAuthorizations: AgentApiKeyDeviceAuthorizationsResource;

  constructor(private readonly options: TyxterBootstrapOptions = {}) {
    const baseUrl = options.baseUrl ?? 'https://api.tyxter.com';
    const http = new PublicHttpClient({
      baseUrl,
      fetchImpl: options.fetch ?? fetch,
      defaultTimeoutMs: options.defaultTimeoutMs ?? 30_000,
    });
    this.agentApiKeyDeviceAuthorizations = new AgentApiKeyDeviceAuthorizationsResource(http);
  }
}


function parseJsonResponse(text: string): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function nonJsonBodyError(res: Response): TyxterApiError {
  const contentType = res.headers.get('content-type') ?? 'no content-type';
  const type =
    res.status === 429
      ? 'rate_limited'
      : res.status >= 500
        ? 'service_unavailable'
        : 'internal_error';
  return new TyxterApiError(res.status, {
    type,
    code: 'non_json_response',
    message: `HTTP ${res.status} with non-JSON body (${contentType})`,
    ...(res.status === 429 || res.status >= 500 ? { retryable: true } : {}),
  });
}

export class HttpClient {
  constructor(
    private readonly cfg: {
      apiKey: string;
      baseUrl: string;
      fetchImpl: typeof fetch;
      defaultTimeoutMs: number;
      /** Send `Tyxter-Dry-Run: true` on every request whose method is not `GET`. */
      dryRun?: boolean;
    },
  ) {}

  async request<TResponse>(
    method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT',
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<TResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.cfg.defaultTimeoutMs);
    try {
      const sentHeaders = {
        'content-type': 'application/json',
        ...sdkUserAgentHeaders(),
        authorization: `Bearer ${this.cfg.apiKey}`,
        ...headers,
        ...(this.cfg.dryRun === true && method !== 'GET' ? { [DRY_RUN_HEADER]: 'true' } : {}),
      };
      const res = await this.cfg.fetchImpl(`${this.cfg.baseUrl}${path}`, {
        method,
        headers: sentHeaders,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      const parsed = parseJsonResponse(text);
      if (!res.ok) {
        throw parsed === undefined ? nonJsonBodyError(res) : parseApiError(res.status, parsed);
      }
      if (parsed === undefined) {
        throw new Error(`tyxter API returned HTTP ${res.status} with a non-JSON body`);
      }
      // An API that does not know the header performs the write: never hand
      // its answer back as a verdict.
      if (asksForDryRun(sentHeaders) && !isDryRunVerdict(parsed)) {
        throw new DryRunNotHonoredError(method, path, res.status, parsed);
      }
      return parsed as TResponse;
    } finally {
      clearTimeout(timeout);
    }
  }

  async requestAbsolute(
    method: 'PUT',
    url: string,
    body: FetchBody,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.cfg.defaultTimeoutMs);
    try {
      return await this.cfg.fetchImpl(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class PublicHttpClient {
  constructor(
    private readonly cfg: {
      baseUrl: string;
      fetchImpl: typeof fetch;
      defaultTimeoutMs: number;
    },
  ) {}

  async request<TResponse>(
    method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT',
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<TResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.cfg.defaultTimeoutMs);
    try {
      const res = await this.cfg.fetchImpl(`${this.cfg.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...sdkUserAgentHeaders(),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      const parsed = parseJsonResponse(text);
      if (!res.ok) {
        throw parsed === undefined ? nonJsonBodyError(res) : parseApiError(res.status, parsed);
      }
      if (parsed === undefined) {
        throw new Error(`tyxter API returned HTTP ${res.status} with a non-JSON body`);
      }
      return parsed as TResponse;
    } finally {
      clearTimeout(timeout);
    }
  }
}

/** @public */
export type { CreateMessageRequest, MessageResponse };
