import type {
  PhoneNumberRentalApprovalRequiredDetails,
  MetaPhoneNumberAlreadyConnectedDetails,
  ServiceWindowRequiredDetails,
  TyxterErrorBody,
  TyxterWireErrorBody,
  TyxterErrorType,
  WebhookListenSessionConflictDetails,
} from './contracts.js';

export class TyxterApiError extends Error {
  readonly status: number;
  readonly type: TyxterErrorType;
  readonly code: string;
  readonly param?: string;
  readonly retryAfterMs?: number;
  readonly retryable?: false;
  readonly requestId?: string;
  readonly traceId?: string;
  readonly docUrl?: string;
  /** Legacy listen-session recovery view. The complete response is in rawBody. */
  readonly details?: WebhookListenSessionConflictDetails;
  /** null when recovery needs engagement, consent or pending-send resolution; absent on unrelated errors. */
  readonly guardReason?: string;
  readonly nextAllowedAt?: string | null;
  /**
   * The rental order a `phone_number_rental_approval_required` refusal created:
   * its id, the `approval_url` to hand to an organization owner or admin, and
   * its `expires_at`. Absent on every other error.
   */
  readonly rentalOrder?: PhoneNumberRentalApprovalRequiredDetails['order'];
  /** Same-organization holder, when supplied on `meta_phone_number_already_connected`. */
  readonly connectedPhoneHolder?: MetaPhoneNumberAlreadyConnectedDetails;
  /** Service-window evidence, when supplied on `service_window_required`. */
  readonly serviceWindow?: ServiceWindowRequiredDetails;
  /** Existing recovery view: metadata from newer error families is in rawBody. */
  readonly body: TyxterErrorBody;
  /** Complete server body, preserved without dropping newer fields. */
  readonly rawBody: TyxterWireErrorBody;

  constructor(status: number, body: TyxterWireErrorBody) {
    super(body.message);
    this.name = 'TyxterApiError';
    this.status = status;
    this.type = body.type;
    this.code = body.code;
    this.param = body.param;
    this.retryAfterMs = body.retry_after_ms;
    this.retryable = body.retryable;
    this.requestId = body.request_id;
    this.traceId = body.trace_id;
    this.docUrl = body.doc_url;
    this.details = body.details && 'active_session' in body.details ? body.details : undefined;
    this.guardReason =
      body.details && 'guard_reason' in body.details ? body.details.guard_reason : undefined;
    this.nextAllowedAt =
      body.details && 'next_allowed_at' in body.details ? body.details.next_allowed_at : undefined;
    this.rentalOrder =
      body.code === 'phone_number_rental_approval_required' &&
      body.details &&
      'order' in body.details
        ? body.details.order
        : undefined;
    this.connectedPhoneHolder =
      body.code === 'meta_phone_number_already_connected' &&
      body.details &&
      'project_id' in body.details &&
      'environment_id' in body.details &&
      'provider_connection_id' in body.details
        ? body.details
        : undefined;
    this.serviceWindow =
      body.code === 'service_window_required' &&
      body.details &&
      'reason' in body.details &&
      'last_inbound_at' in body.details &&
      (body.details.reason === 'no_inbound' ||
        body.details.reason === 'window_expired' ||
        body.details.reason === 'recipient_ambiguous') &&
      (body.details.last_inbound_at === null || typeof body.details.last_inbound_at === 'string')
        ? body.details
        : undefined;
    const { details: _details, ...fields } = body;
    this.body = this.details ? { ...fields, details: this.details } : fields;
    this.rawBody = body;
  }
}

/**
 * Reads an answer's body as JSON. A proxy, load balancer or CDN between the
 * caller and the API can answer with its own page: that throws a
 * `TyxterApiError` with the HTTP status, so the caller can tell an outage from
 * a bug. It sets no `retryable`, because the answer does not say whether the
 * request was processed.
 */
export async function readJsonBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // A caller's own `fetch` can return a response without a real `Headers`.
    const headers = res.headers as Partial<Headers> | undefined;
    const contentType = headers?.get?.('content-type') ?? 'no content type';
    throw new TyxterApiError(res.status, {
      type:
        res.status === 429
          ? 'rate_limited'
          : res.status >= 500
            ? 'service_unavailable'
            : 'internal_error',
      code: 'non_json_response',
      message: `HTTP ${res.status} with a body that is not JSON (${contentType}).`,
    });
  }
}

export function parseApiError(status: number, parsed: unknown): TyxterApiError | Error {
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'error' in parsed &&
    typeof (parsed as { error: unknown }).error === 'object' &&
    (parsed as { error: { type?: unknown } }).error?.type
  ) {
    return new TyxterApiError(status, (parsed as { error: TyxterWireErrorBody }).error);
  }
  return new Error(`tyxter API error ${status}: ${JSON.stringify(parsed)}`);
}
