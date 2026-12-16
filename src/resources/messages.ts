import type {
  CreateMessageRequest,
  ListMessagesQuery,
  ListMessagesResponse,
  MessageMediaTranscriptResponse,
  MessageDetailResponse,
  DryRunVerdict,
  MessageResponse,
  TypingIndicatorResponse,
  RequestMessageMediaTranscription,
} from '../contracts.js';
import type { HttpClient } from '../client.js';
import { assertDryRunOption, DRY_RUN_HEADER } from '../dry-run.js';
import { toQs } from './internal.js';

type MessageKind = CreateMessageRequest['message']['type'];
type FlattenMessageInput<TRequest extends CreateMessageRequest> =
  TRequest extends CreateMessageRequest
    ? Omit<TRequest, 'message'> & Omit<TRequest['message'], 'type'>
    : never;
type CreateMessageInput<TType extends MessageKind> = FlattenMessageInput<
  Extract<CreateMessageRequest, { message: { type: TType } }>
>;
type SendMessageOptions = { idempotencyKey?: string; traceId?: string };
/** Options for a send. `dryRun` may only be `false` here; see `DryRunMessageOptions`. */
export type CreateMessageOptions = SendMessageOptions & { dryRun?: false };
/**
 * Beta. `dryRun: true` sends the `Tyxter-Dry-Run: true` header with the
 * caller's body unchanged: Tyxter runs the checks of a real send and answers
 * with a `DryRunVerdict`, or throws the error the send would get, without
 * creating or sending a message. The request counts against the send rate
 * limit, and the API ignores `idempotencyKey` on it. On a client built with
 * `dryRun: true` every send is a dry run, whatever this option says.
 */
export type DryRunMessageOptions = SendMessageOptions & { dryRun: true };
/** A `dryRun` known only at run time types the result as either answer. */
export type AnyCreateMessageOptions = SendMessageOptions & { dryRun?: boolean };
export type CreateMessageResult = MessageResponse | DryRunVerdict;
export type TypingIndicatorOptions = { idempotencyKey?: string; traceId?: string };
/** Required because retry creates one bounded manual transcription generation. */
export type RetryMessageMediaTranscriptionOptions = { idempotencyKey: string; traceId?: string };

export class MessagesResource {
  constructor(private readonly http: HttpClient) {}

  create(input: CreateMessageRequest, options: DryRunMessageOptions): Promise<DryRunVerdict>;
  create(input: CreateMessageRequest, options?: CreateMessageOptions): Promise<MessageResponse>;
  create(
    input: CreateMessageRequest,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async create(
    input: CreateMessageRequest,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    if (options.traceId) headers['tyxter-trace-id'] = options.traceId;
    // The body is always the caller's input, unchanged. An untyped caller's
    // `dryRun: 'false'` is refused here rather than read as a send.
    assertDryRunOption(options.dryRun, 'messages.create options.dryRun');
    if (options.dryRun === true) headers[DRY_RUN_HEADER] = 'true';
    return this.http.request<CreateMessageResult>('POST', '/v1/messages', input, headers);
  }

  sendText(
    input: CreateMessageInput<'text'>,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendText(
    input: CreateMessageInput<'text'>,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendText(
    input: CreateMessageInput<'text'>,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendText(
    input: CreateMessageInput<'text'>,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const { text, ...base } = input;
    return this.create(
      { ...base, message: { type: 'text', text } } as CreateMessageRequest,
      options,
    );
  }

  sendTemplate(
    input: CreateMessageInput<'template'>,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendTemplate(
    input: CreateMessageInput<'template'>,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendTemplate(
    input: CreateMessageInput<'template'>,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendTemplate(
    input: CreateMessageInput<'template'>,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const { template, ...base } = input;
    return this.create(
      { ...base, message: { type: 'template', template } } as CreateMessageRequest,
      options,
    );
  }

  sendMedia(
    input: CreateMessageInput<'media'>,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendMedia(
    input: CreateMessageInput<'media'>,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendMedia(
    input: CreateMessageInput<'media'>,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendMedia(
    input: CreateMessageInput<'media'>,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const { media, ...base } = input;
    return this.create(
      { ...base, message: { type: 'media', media } } as CreateMessageRequest,
      options,
    );
  }

  sendInteractive(
    input: CreateMessageInput<'interactive'>,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendInteractive(
    input: CreateMessageInput<'interactive'>,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendInteractive(
    input: CreateMessageInput<'interactive'>,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendInteractive(
    input: CreateMessageInput<'interactive'>,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const { interactive, ...base } = input;
    return this.create(
      { ...base, message: { type: 'interactive', interactive } } as CreateMessageRequest,
      options,
    );
  }

  sendFlow(
    input: CreateMessageInput<'flow'>,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendFlow(
    input: CreateMessageInput<'flow'>,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendFlow(
    input: CreateMessageInput<'flow'>,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendFlow(
    input: CreateMessageInput<'flow'>,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    const { flow, ...base } = input;
    return this.create(
      { ...base, message: { type: 'flow', flow } } as CreateMessageRequest,
      options,
    );
  }

  async list(query: Partial<ListMessagesQuery> = {}): Promise<ListMessagesResponse> {
    return this.http.request<ListMessagesResponse>('GET', `/v1/messages${toQs(query)}`);
  }

  async retrieve(messageId: string): Promise<MessageDetailResponse> {
    return this.http.request<MessageDetailResponse>('GET', `/v1/messages/${messageId}`);
  }

  async requestTranscription(
    messageId: string,
    input: RequestMessageMediaTranscription = {},
    options: { idempotencyKey?: string; traceId?: string } = {},
  ): Promise<MessageMediaTranscriptResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    if (options.traceId) headers['tyxter-trace-id'] = options.traceId;
    return this.http.request<MessageMediaTranscriptResponse>(
      'POST',
      `/v1/messages/${messageId}/transcription`,
      input,
      headers,
    );
  }

  async retrieveTranscription(
    messageId: string,
    options: { traceId?: string } = {},
  ): Promise<MessageMediaTranscriptResponse> {
    return this.http.request<MessageMediaTranscriptResponse>(
      'GET',
      `/v1/messages/${messageId}/transcription`,
      undefined,
      options.traceId ? { 'tyxter-trace-id': options.traceId } : {},
    );
  }

  async retryTranscription(
    messageId: string,
    input: RequestMessageMediaTranscription,
    options: RetryMessageMediaTranscriptionOptions,
  ): Promise<MessageMediaTranscriptResponse> {
    const rawIdempotencyKey = options?.idempotencyKey;
    if (typeof rawIdempotencyKey !== 'string' || rawIdempotencyKey.trim().length === 0) {
      throw new TypeError(
        'messages.retryTranscription requires a non-blank options.idempotencyKey.',
      );
    }

    const headers: Record<string, string> = { 'idempotency-key': rawIdempotencyKey.trim() };
    if (options.traceId) headers['tyxter-trace-id'] = options.traceId;
    return this.http.request<MessageMediaTranscriptResponse>(
      'POST',
      `/v1/messages/${messageId}/transcription/retry`,
      input,
      headers,
    );
  }

  async cancel(
    messageId: string,
    options: { idempotencyKey?: string } = {},
  ): Promise<MessageDetailResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    return this.http.request<MessageDetailResponse>(
      'POST',
      `/v1/messages/${messageId}/cancel`,
      undefined,
      headers,
    );
  }

  /**
   * Marks an inbound WhatsApp message as read and shows the typing indicator on
   * that conversation. Both effects always travel together.
   *
   * WhatsApp draws the indicator for at most 25 seconds and dismisses it as soon
   * as the reply is delivered, so call this immediately before composing rather
   * than on receipt. Only inbound WhatsApp messages received within the last 30
   * days can be targeted. Nothing is persisted — no message is created, no webhook
   * fires, and there is no delivery status to poll — so the returned
   * acknowledgement is the only confirmation, and the call is never billed.
   *
   * Pass idempotencyKey to make a retry replay the first 202 without asking
   * WhatsApp again; without one, every call is a new ask. Pass traceId to join
   * the 202 request to the asynchronously dispatched provider attempt.
   */
  async typing(
    messageId: string,
    options: TypingIndicatorOptions = {},
  ): Promise<TypingIndicatorResponse> {
    const headers: Record<string, string> = {};
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    if (options.traceId) headers['tyxter-trace-id'] = options.traceId;
    return this.http.request<TypingIndicatorResponse>(
      'POST',
      `/v1/messages/${messageId}/typing`,
      undefined,
      headers,
    );
  }
}
