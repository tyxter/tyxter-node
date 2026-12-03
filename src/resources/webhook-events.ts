import type {
  BulkResendWebhookEventsRequest,
  BulkResendWebhookEventsResponse,
  CreateWebhookListenSessionRequest,
  ListenWebhookEventsQuery,
  ListenWebhookEventsResponse,
  ListWebhookEventsQuery,
  ListWebhookEventsResponse,
  ResendWebhookEventResponse,
  RetrieveListenWebhookEventQuery,
  WebhookEventLogResponse,
  WebhookListenSessionResponse,
} from '../contracts.js';
import type { HttpClient } from '../client.js';
import { toQs } from './internal.js';

export class WebhookEventsResource {
  constructor(private readonly http: HttpClient) {}

  async list(query: Partial<ListWebhookEventsQuery> = {}): Promise<ListWebhookEventsResponse> {
    return this.http.request<ListWebhookEventsResponse>('GET', `/v1/webhook-events${toQs(query)}`);
  }

  /**
   * Long-polls the pull feed of customer-visible webhook events (`GET /v1/webhook-events/listen`).
   * Production keys need no listen session. Send `next_cursor` back as `cursor` on every poll: a
   * cursor continues across sessions or with none, and `next_cursor` is never null after a read
   * that passed one. A cursor read is bounded by its cursor and by event retention (about 30
   * days; financial and fiscal event types longer), never by a session. An event whose writing
   * transaction is still open is delayed until it commits, never skipped. Without a cursor or
   * session, a production poll starts at the current tail unless `start_at: 'oldest'`; sandbox
   * starts at oldest. One long poll (`wait_ms` above 0) is open per environment at a time: another
   * is refused with 409 `webhook_listen_already_active`, and a `wait_ms: 0` poll never is. Each
   * poller reads the whole feed with its own cursor and all share the environment poll budget.
   */
  async listen(
    query: Partial<ListenWebhookEventsQuery> = {},
  ): Promise<ListenWebhookEventsResponse> {
    return this.http.request<ListenWebhookEventsResponse>(
      'GET',
      `/v1/webhook-events/listen${toQs(query)}`,
    );
  }

  /**
   * Retrieves one listen event by id while it is retained (about 30 days; financial and fiscal
   * event types longer). Production keys need no listen session.
   */
  async retrieveListenEvent(
    outboxEventId: string,
    query: Partial<RetrieveListenWebhookEventQuery> = {},
  ): Promise<WebhookEventLogResponse> {
    return this.http.request<WebhookEventLogResponse>(
      'GET',
      `/v1/webhook-events/listen/${encodeURIComponent(outboxEventId)}${toQs(query)}`,
    );
  }

  /**
   * Creates a short-lived production listen session.
   *
   * @deprecated Production `listen()` and `retrieveListenEvent()` need no session: poll without
   * one and send `next_cursor` back as `cursor`. The route keeps working for existing callers.
   */
  async createListenSession(
    input: CreateWebhookListenSessionRequest = {},
    options: { idempotencyKey?: string } = {},
  ): Promise<WebhookListenSessionResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<WebhookListenSessionResponse>(
      'POST',
      '/v1/webhook-events/listen-sessions',
      input,
      headers,
    );
  }

  /**
   * Disables a production listen session before its automatic expiry.
   *
   * @deprecated Production `listen()` needs no session: stop passing `listen_session_id`. The
   * route keeps working for existing callers.
   */
  async disableListenSession(id: string): Promise<WebhookListenSessionResponse> {
    return this.http.request<WebhookListenSessionResponse>(
      'DELETE',
      `/v1/webhook-events/listen-sessions/${encodeURIComponent(id)}`,
    );
  }

  async retrieve(id: string): Promise<WebhookEventLogResponse> {
    return this.http.request<WebhookEventLogResponse>('GET', `/v1/webhook-events/${id}`);
  }

  async resend(
    id: string,
    options: { idempotencyKey?: string } = {},
  ): Promise<ResendWebhookEventResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<ResendWebhookEventResponse>(
      'POST',
      `/v1/webhook-events/${id}/resend`,
      undefined,
      headers,
    );
  }

  async bulkResend(
    input: BulkResendWebhookEventsRequest,
    options: { idempotencyKey?: string } = {},
  ): Promise<BulkResendWebhookEventsResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<BulkResendWebhookEventsResponse>(
      'POST',
      '/v1/webhook-events/bulk-resend',
      input,
      headers,
    );
  }
}
