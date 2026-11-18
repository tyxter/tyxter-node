import type { PhoneNumberMutationResponse } from '../display-name-contracts.js';
import type {
  ConnectPhoneNumberRequest,
  CreateMetaDiagnosticsCheckRequest,
  MetaDiagnosticsResponse,
  CompleteSalvyPhoneRegistrationRequest,
  CreatePhoneNumberOrderRequest,
  ImportSalvyPhoneNumberRequest,
  ListAvailableRegionsResponse,
  ListPhoneNumbersResponse,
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
   * Sandbox: 202 with a simulated number. Production rents nothing: the request
   * creates a rental order and rejects with `TyxterApiError` 409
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
   * 201 — asks to rent one Tyxter-provisioned number. In production the order
   * awaits an owner or admin at its `approval_url` and nothing is charged until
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
   * Flips the number to `disconnected`. Disconnecting does not end a rental: a Tyxter-rented
   * number keeps billing until `release`.
   */
  async disconnect(id: string): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>(
      'DELETE',
      `/v1/phone-numbers/${encodeURIComponent(id)}`,
    );
  }

  /** Ends optional customer-Salvy management and keeps this same BYON phone. */
  async convertToByon(id: string, idempotencyKey: string): Promise<PhoneNumberResponse> {
    return this.http.request<PhoneNumberResponse>(
      'POST',
      `/v1/phone-numbers/${encodeURIComponent(id)}/convert-to-byon`,
      {},
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  /** 202 — Salvy phones go release_requested → released via the worker; BYON releases directly. */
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
