import type { HttpClient } from '../client.js';
import type {
  CreatePaymentRequest,
  ListPaymentsQuery,
  ListPaymentsResponse,
  PaymentResponse,
  RequestPaymentApprovalRequest,
} from '../contracts.js';
import { toQs, writeHeaders as paymentHeaders } from './internal.js';

export type PaymentWriteOptions = { idempotencyKey?: string; traceId?: string };

export class PaymentsResource {
  constructor(private readonly http: HttpClient) {}

  async create(
    input: CreatePaymentRequest,
    options: PaymentWriteOptions = {},
  ): Promise<PaymentResponse> {
    return this.http.request<PaymentResponse>(
      'POST',
      '/v1/payments',
      input,
      paymentHeaders(options),
    );
  }

  async list(query: Partial<ListPaymentsQuery> = {}): Promise<ListPaymentsResponse> {
    return this.http.request<ListPaymentsResponse>('GET', `/v1/payments${toQs(query)}`);
  }

  async retrieve(paymentId: string): Promise<PaymentResponse> {
    return this.http.request<PaymentResponse>('GET', `/v1/payments/${paymentId}`);
  }

  async cancel(paymentId: string, options: PaymentWriteOptions = {}): Promise<PaymentResponse> {
    return this.http.request<PaymentResponse>(
      'POST',
      `/v1/payments/${paymentId}/cancel`,
      {},
      paymentHeaders(options),
    );
  }

  async requestApproval(
    paymentId: string,
    input: RequestPaymentApprovalRequest = {},
    options: PaymentWriteOptions = {},
  ): Promise<PaymentResponse> {
    return this.http.request<PaymentResponse>(
      'POST',
      `/v1/payments/${paymentId}/request-approval`,
      input,
      paymentHeaders(options),
    );
  }
}
