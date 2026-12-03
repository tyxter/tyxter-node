import type { MetaConnectionMutationResponse } from '../display-name-contracts.js';
import type { HttpClient } from '../client.js';
import type {
  DeleteProviderConnectionResponse,
  ExchangeMetaOAuthCodeRequest,
  ListProviderConnectionsResponse,
  ListSalvyNumbersResponse,
  MetaOnboardingConfigResponse,
  ProviderConnectionReadResponse,
  ProviderConnectionResponse,
  ProviderConnectionStatusResponse,
  RegisterSalvyConnectionRequest,
  RotateSalvyConnectionRequest,
} from '../contracts.js';
import { toQs } from './internal.js';

export interface ListProviderConnectionsQuery {
  limit?: number;
  starting_after?: string;
}

export class ProviderConnectionsResource {
  readonly meta = {
    onboarding: () => this.metaOnboarding(),
    exchangeOAuth: (body: ExchangeMetaOAuthCodeRequest, idempotencyKey?: string) =>
      this.exchangeMetaOAuthCode(body, idempotencyKey),
    completeRegistration: (connectionId: string, idempotencyKey?: string) =>
      this.completeMetaRegistration(connectionId, idempotencyKey),
  };

  readonly salvy = {
    register: (body: RegisterSalvyConnectionRequest, idempotencyKey: string) =>
      this.registerSalvy(body, idempotencyKey),
    rotate: (connectionId: string, body: RotateSalvyConnectionRequest, idempotencyKey: string) =>
      this.rotateSalvy(connectionId, body, idempotencyKey),
    refreshDiscovery: (connectionId: string, idempotencyKey: string) =>
      this.refreshSalvyDiscovery(connectionId, idempotencyKey),
    listNumbers: (connectionId: string, query: ListProviderConnectionsQuery = {}) =>
      this.listSalvyNumbers(connectionId, query),
  };

  constructor(private readonly http: HttpClient) {}

  async list(query: ListProviderConnectionsQuery = {}): Promise<ListProviderConnectionsResponse> {
    const qs = toQs({
      limit: query.limit,
      starting_after: query.starting_after,
    });
    return this.http.request<ListProviderConnectionsResponse>(
      'GET',
      `/v1/provider-connections${qs}`,
    );
  }

  async status(): Promise<ProviderConnectionStatusResponse> {
    return this.http.request<ProviderConnectionStatusResponse>(
      'GET',
      '/v1/provider-connections/status',
    );
  }

  async metaOnboarding(): Promise<MetaOnboardingConfigResponse> {
    return this.http.request<MetaOnboardingConfigResponse>(
      'GET',
      '/v1/provider-connections/meta/onboarding',
    );
  }

  async registerSalvy(
    body: RegisterSalvyConnectionRequest,
    idempotencyKey: string,
  ): Promise<ProviderConnectionResponse> {
    return this.http.request<ProviderConnectionResponse>(
      'POST',
      '/v1/provider-connections/salvy',
      body,
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  async rotateSalvy(
    connectionId: string,
    body: RotateSalvyConnectionRequest,
    idempotencyKey: string,
  ): Promise<ProviderConnectionResponse> {
    return this.http.request<ProviderConnectionResponse>(
      'POST',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}/salvy/rotate`,
      body,
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  async refreshSalvyDiscovery(
    connectionId: string,
    idempotencyKey: string,
  ): Promise<ProviderConnectionResponse> {
    return this.http.request<ProviderConnectionResponse>(
      'POST',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}/salvy/discovery`,
      {},
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  async listSalvyNumbers(
    connectionId: string,
    query: ListProviderConnectionsQuery = {},
  ): Promise<ListSalvyNumbersResponse> {
    const qs = toQs({ limit: query.limit, starting_after: query.starting_after });
    return this.http.request<ListSalvyNumbersResponse>(
      'GET',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}/salvy/numbers${qs}`,
    );
  }

  /**
   * Accepts a Facebook JS SDK OAuth code and resolves with `202`: the
   * connection with its `operation` (`kind: 'meta_oauth_exchange'`) `queued`.
   * The single-use code is sealed; Tyxter sends it to Meta at most once, never
   * twice, and completes Embedded Signup afterwards, outside this request.
   * Sending the same code again while its exchange is queued resolves with
   * that exchange's connection; a different code replaces it. Poll
   * `retrieve(connection.id)` until `operation.state` is `succeeded` (the
   * connection is `connected`) or `failed` (`operation.error_code` is the
   * stable code, such as `meta_oauth_exchange_failed` for a rejected code or
   * `meta_payment_method_required`; `meta_oauth_exchange_unavailable` means the
   * exchange could not be completed and a new signup is needed), or `operation`
   * is null (a credential write from an older API image replaced it). Refusals that
   * need no Meta call still reject synchronously with `TyxterApiError`. Reusing
   * the `idempotencyKey` resolves with the stored `202` body. The `202` carries
   * display-name `warnings` only for a `display_name` the request supplied; the
   * WhatsApp Business Account name read from Meta later gets none here.
   */
  async exchangeMetaOAuthCode(
    body: ExchangeMetaOAuthCodeRequest,
    idempotencyKey?: string,
  ): Promise<MetaConnectionMutationResponse> {
    return this.http.request<MetaConnectionMutationResponse>(
      'POST',
      '/v1/provider-connections/meta/oauth',
      body,
      idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    );
  }

  /**
   * Finishes a Meta WhatsApp connection left `pending` because signup stopped
   * after the access token was already brokered — no browser signup run, no
   * request body. Resolves with `202`: the still-`pending` connection with its
   * `operation` (`kind: 'meta_registration_completion'`) `queued`; Tyxter re-runs
   * the remaining provider steps from the stored credentials afterwards, outside
   * this request. Poll `retrieve(connectionId)` until `operation.state` is
   * `succeeded` (the connection is `connected`) or `failed` (`operation.error_code`
   * is the stable code, such as `meta_payment_method_required`; the connection
   * stays `pending` and can be completed again once the cause is fixed), or
   * `operation.kind` changes (a newer credential operation replaced it), or
   * `operation` is null (a credential write
   * from an older API image replaced it). Calling it again while a completion is
   * queued resolves with that one. Refusals that need no Meta call (an already
   * connected connection, no stored credential, a sandbox environment, a policy
   * suspension, missing app credentials) still reject synchronously with
   * `TyxterApiError`. Reusing the `idempotencyKey` resolves with the stored
   * `202` body.
   */
  async completeMetaRegistration(
    connectionId: string,
    idempotencyKey?: string,
  ): Promise<MetaConnectionMutationResponse> {
    return this.http.request<MetaConnectionMutationResponse>(
      'POST',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}/meta/complete-registration`,
      undefined,
      idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    );
  }

  /**
   * Reads one connection, including the `operation` of an asynchronous connect
   * such as `exchangeMetaOAuthCode` or `completeMetaRegistration`; poll it until
   * that operation is no longer `queued`.
   */
  async retrieve(connectionId: string): Promise<ProviderConnectionReadResponse> {
    return this.http.request<ProviderConnectionReadResponse>(
      'GET',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}`,
    );
  }

  async delete(connectionId: string): Promise<DeleteProviderConnectionResponse> {
    return this.http.request<DeleteProviderConnectionResponse>(
      'DELETE',
      `/v1/provider-connections/${encodeURIComponent(connectionId)}`,
    );
  }
}
