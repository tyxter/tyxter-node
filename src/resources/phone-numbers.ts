import type { PhoneNumberMutationResponse } from '../display-name-contracts.js';
import type {
  ConnectPhoneNumberRequest,
  CreateMetaDiagnosticsCheckRequest,
  MetaDiagnosticsResponse,
  CompleteSalvyPhoneRegistrationRequest,
  CreatePhoneNumberOrderRequest,
  DeleteProviderConnectionResponse,
  ImportSalvyPhoneNumberRequest,
  ListAvailableRegionsResponse,
  ListPhoneNumbersResponse,
  PhoneNumberCancelRenewalResponse,
  PhoneNumberOrderResponse,
  PhoneRentalContractResponse,
  PhoneNumberResponse,
  PhoneNumberReadResponse,
  ProvisionPhoneNumberRequest,
  TransferPhoneNumberRequest,
} from '../contracts.js';
import type { HttpClient } from '../client.js';
import { toQs } from './internal.js';

export class PhoneNumbersResource {
  constructor(private readonly http: HttpClient) {}

  async list(
    query: { limit?: number; starting_after?: string; status?: string } = {},
  ): Promise<ListPhoneNumbersResponse> {
    return this.http.request<ListPhoneNumbersResponse>('GET', `/v1/phone-numbers${toQs(query)}`);
  }

  async retrieve(id: string): Promise<PhoneNumberReadResponse> {
    return this.http.request<PhoneNumberReadResponse>(
      'GET',
      `/v1/phone-numbers/${encodeURIComponent(id)}`,
    );
  }

  /** Reads the approval-time rental record and today's terms, including during credit exhaustion. */
  async retrieveRentalContract(id: string): Promise<PhoneRentalContractResponse> {
    return this.http.request<PhoneRentalContractResponse>(
      'GET',
      `/v1/phone-numbers/${encodeURIComponent(id)}/rental-contract`,
    );
  }

  /** 202 — request a worker check, then poll getMetaDiagnostics for the stored result. */
  async requestMetaDiagnostics(
    id: string,
    input: CreateMetaDiagnosticsCheckRequest = {},
    options: { idempotencyKey?: string } = {},
  ): Promise<MetaDiagnosticsResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<MetaDiagnosticsResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/meta-diagnostics`,
      input,
      headers,
    );
  }

  /** Reads the stored answer without requesting another provider read. */
  async getMetaDiagnostics(id: string): Promise<MetaDiagnosticsResponse> {
    return this.http.request<MetaDiagnosticsResponse>(
      'GET',
      `/v1/phone-numbers/${encodeURIComponent(id)}/meta-diagnostics`,
    );
  }

  /**
   * Sandbox returns 202 with a simulated number. Production creates an order
   * for a WhatsApp-only line rented from Tyxter without starting the rental.
   * The line works only through Meta’s Cloud API and supports no regular SMS, voice calls or
   * mobile data. Its only SMS is the WhatsApp verification code, shown in the dashboard. The
   * WhatsApp and WhatsApp Business phone apps are unsupported.
   * The request rejects with `TyxterApiError` 409
   * `phone_number_rental_approval_required`, whose `rentalOrder` holds the
   * order's `id`, `approval_url` and `expires_at`. Hand `approval_url` to an
   * organization owner or admin, then poll `retrieveOrder(rentalOrder.id)`; do
   * not also call `createOrder`. Replaying the `idempotencyKey` of that request
   * rejects with the same 409 for the same order; a key first used before
   * production provision began creating orders resolves with its stored 202.
   */
  async provision(
    input: ProvisionPhoneNumberRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberMutationResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<PhoneNumberMutationResponse>(
      'POST',
      '/v1/phone-numbers/provision',
      input,
      headers,
    );
  }

  /**
   * Returns 201 for a rental order. In production the order is for a
   * WhatsApp-only line rented from Tyxter.
   * The line works only through Meta’s Cloud API and supports no regular SMS, voice calls or
   * mobile data. Its only SMS is the WhatsApp verification code, shown in the dashboard. The
   * WhatsApp and WhatsApp Business phone apps are unsupported.
   * The order awaits an owner or admin at its `approval_url` and nothing is charged until
   * they approve; in sandbox it is approved on creation. A replayed
   * `idempotencyKey` returns the order as it was created: call `retrieveOrder`
   * for its current status.
   */
  async createOrder(
    input: CreatePhoneNumberOrderRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberOrderResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<PhoneNumberOrderResponse>(
      'POST',
      '/v1/phone-numbers/orders',
      input,
      headers,
    );
  }

  /** Reads a rental order with its current status; an unknown id is 404 phone_number_order_not_found. */
  async retrieveOrder(orderId: string): Promise<PhoneNumberOrderResponse> {
    return this.http.request<PhoneNumberOrderResponse>(
      'GET',
      `/v1/phone-numbers/orders/${encodeURIComponent(orderId)}`,
    );
  }

  async connect(
    input: ConnectPhoneNumberRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberMutationResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<PhoneNumberMutationResponse>(
      'POST',
      '/v1/phone-numbers/connect',
      input,
      headers,
    );
  }

  /** Imports one explicitly selected cached account-owned Salvy resource. */
  async importSalvy(
    input: ImportSalvyPhoneNumberRequest,
    idempotencyKey: string,
  ): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>('POST', '/v1/phone-numbers/import-salvy', input, {
      'Idempotency-Key': idempotencyKey,
    });
  }

  /** Queues independent Meta ownership validation for an imported Salvy number. */
  async completeSalvyRegistration(
    id: string,
    input: CompleteSalvyPhoneRegistrationRequest,
    idempotencyKey: string,
  ): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/salvy/complete-registration`,
      input,
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  /**
   * Disconnect a number from Tyxter. Marks an eligible record `disconnected` and emits
   * `phone_number.disconnected`. Makes no Meta call, does not free the number for WhatsApp
   * onboarding elsewhere, and does not end a rental. To free it for WhatsApp onboarding, use
   * `disconnectFromMeta`. For an active, verifying or disconnected line rented from Tyxter, use
   * `cancelRenewal`. If a failed record still holds the line, contact support
   * through `POST /v1/feedback` with its phone number id.
   */
  async disconnect(id: string): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>(
      'DELETE',
      `/v1/phone-numbers/${encodeURIComponent(id)}`,
    );
  }

  /** Ends the Salvy import link and keeps the same BYON phone. */
  async convertToByon(id: string, idempotencyKey: string): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/convert-to-byon`,
      {},
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  /**
   * 202 — A line you own is released in Tyxter immediately. For a line imported from your Salvy
   * account, this ends the import link and leaves the line in your Salvy account. The worker
   * releases sandbox rentals. A held production WhatsApp-only line rented from Tyxter returns
   * 409 `phone_number_rental_action_required`. Use `cancelRenewal` while it is active, verifying
   * or disconnected. If a failed record still holds the line, contact support through
   * `POST /v1/feedback` with its phone number id.
   */
  async release(
    id: string,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<PhoneNumberResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/release`,
      undefined,
      headers,
    );
  }

  /**
   * Stops future monthly charges and schedules release at the end of this UTC month. The line
   * stops counting toward the phone-number limits at once, so a replacement can be ordered.
   */
  async cancelRenewal(
    id: string,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberCancelRenewalResponse> {
    return this.http.request(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/cancel-renewal`,
      undefined,
      options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {},
    );
  }

  /**
   * Disconnect a number from Meta (WhatsApp), for any line source. Applies when the number is the
   * only number its environment's Meta WhatsApp connection serves: disconnects that connection,
   * frees the number for WhatsApp onboarding elsewhere and returns the disconnected connection, as
   * `providerConnections.delete` does. The phone line is untouched: a line rented from Tyxter
   * stays active and billed, and can connect to WhatsApp again with Embedded Signup. Makes no Meta
   * call. Requires `provider_connections:write`. A number that shares the connection returns 409
   * `phone_number_meta_connection_shared`; one with no Meta connection of its own returns 409
   * `phone_number_not_linked_to_meta`.
   */
  async disconnectFromMeta(
    id: string,
    options: { idempotencyKey?: string } = {},
  ): Promise<DeleteProviderConnectionResponse> {
    return this.http.request(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/disconnect-from-meta`,
      undefined,
      options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {},
    );
  }

  /** Moves a number between environments in the same organization. */
  async transfer(
    id: string,
    input: TransferPhoneNumberRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<PhoneNumberResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<PhoneNumberResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/transfer`,
      input,
      headers,
    );
  }

  async availableRegions(): Promise<ListAvailableRegionsResponse> {
    return this.http.request<ListAvailableRegionsResponse>(
      'GET',
      '/v1/phone-numbers/available-regions',
    );
  }
}
