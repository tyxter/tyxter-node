import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Tyxter } from './client.js';
import { TyxterApiError } from './api-error.js';
import type { TyxterErrorBody, TyxterErrorResponse } from './contracts.js';

function withErrorResponse(status: number, body: unknown) {
  const fetchImpl = vi.fn(async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  return new Tyxter({
    apiKey: 'tx_sandbox_aaaaaaaaaaaaaaaaaaaaaaaa',
    baseUrl: 'http://test',
    fetch: fetchImpl,
  });
}

describe('TyxterApiError', () => {
  it.each([undefined, 'https://tyxter.com/docs/errors#guard-identical-content'])(
    'preserves optional doc_url through the client and exposes docUrl: %s',
    async (doc_url) => {
      const body = {
        type: 'validation_error' as const,
        code: 'recipient_duplicate_message',
        message: 'Tyxter recipient guard refused this send.',
        ...(doc_url === undefined ? {} : { doc_url }),
        details: { guard_reason: 'identical_content', next_allowed_at: null },
      };
      const error = await withErrorResponse(400, { error: body })
        .messages.list()
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(TyxterApiError);
      if (!(error instanceof TyxterApiError)) throw error;
      expectTypeOf(error.docUrl).toEqualTypeOf<string | undefined>();
      expectTypeOf(error.rawBody.doc_url).toEqualTypeOf<string | undefined>();
      expectTypeOf(error.body.doc_url).toEqualTypeOf<string | undefined>();
      expect(error.docUrl).toBe(doc_url);
      expect(error.rawBody).toEqual(body);
      expect(error.body.doc_url).toBe(doc_url);
      expect(error.body).not.toHaveProperty('details');
    },
  );
  it('exposes a connected phone holder only for its code and details variant', async () => {
    const holder = {
      project_id: 'prj_holder',
      environment_id: 'env_holder',
      provider_connection_id: 'pc_holder',
    };
    const body = {
      type: 'conflict' as const,
      code: 'meta_phone_number_already_connected',
      message: 'This Meta phone is connected elsewhere.',
      param: 'phone_number_id',
    };
    const err = await withErrorResponse(409, { error: { ...body, details: holder } })
      .providerConnections.list()
      .catch((error: unknown) => error);
    expect(err).toBeInstanceOf(TyxterApiError);
    if (!(err instanceof TyxterApiError)) throw err;
    expect(err.connectedPhoneHolder).toEqual(holder);
    expect(err.rawBody.details).toEqual(holder);
    expect(err.body).toEqual(body);
    expect(err.details).toBeUndefined();
    expect(new TyxterApiError(409, body).connectedPhoneHolder).toBeUndefined();
    expect(
      new TyxterApiError(409, { ...body, code: 'other_conflict', details: holder })
        .connectedPhoneHolder,
    ).toBeUndefined();
    expect(
      new TyxterApiError(409, { ...body, details: { next_allowed_at: null } }).connectedPhoneHolder,
    ).toBeUndefined();
  });

  it.each([
    { reason: 'no_inbound', last_inbound_at: null },
    { reason: 'window_expired', last_inbound_at: '2026-10-25T12:00:00.000-03:00' },
    { reason: 'recipient_ambiguous', last_inbound_at: null },
  ] as const)(
    'exposes service-window evidence for $reason and keeps legacy views',
    async (details) => {
      const response = {
        error: {
          type: 'validation_error',
          code: 'service_window_required',
          message: 'An open customer-service window is required.',
          param: 'message.type',
          details,
        },
      };
      const client = withErrorResponse(400, response);
      const err = await client.messages.list().catch((caught: unknown) => caught);
      expect(err).toBeInstanceOf(TyxterApiError);
      if (!(err instanceof TyxterApiError)) throw err;
      expect(err.serviceWindow).toEqual(details);
      expect(err.rawBody).toEqual(response.error);
      expect(err.body).toEqual({
        type: 'validation_error',
        code: 'service_window_required',
        message: response.error.message,
        param: 'message.type',
      });
      expect(err.details).toBeUndefined();
      expect(err.guardReason).toBeUndefined();
      expect(err.nextAllowedAt).toBeUndefined();
      expect(err.rentalOrder).toBeUndefined();
    },
  );

  it('omits the service-window view on other codes and absent or malformed evidence', async () => {
    const error = {
      type: 'validation_error',
      code: 'service_window_required',
      message: 'An open customer-service window is required.',
    } as const;
    for (const code of [
      'recipient_duplicate_message',
      'phone_number_rental_approval_required',
      'future_error',
    ]) {
      const err = new TyxterApiError(400, {
        ...error,
        code,
        details: { reason: 'no_inbound', last_inbound_at: null },
      });
      expect(err.serviceWindow, code).toBeUndefined();
    }
    for (const details of [
      undefined,
      { next_allowed_at: null },
      { reason: 'no_inbound' },
      { last_inbound_at: null },
      { reason: 'unknown', last_inbound_at: null },
      { reason: 'no_inbound', last_inbound_at: 0 },
    ]) {
      const client = withErrorResponse(400, { error: { ...error, details } });
      const err = await client.messages.list().catch((caught: unknown) => caught);
      expect(err).toBeInstanceOf(TyxterApiError);
      if (!(err instanceof TyxterApiError)) throw err;
      expect(err.serviceWindow).toBeUndefined();
      expect(err.rawBody.details).toEqual(details);
    }
  });

  it.each(['recipient_duplicate_message', 'recipient_frequency_capped'])(
    'preserves %s and its retry timestamp',
    async (code) => {
      const details = {
        next_allowed_at: '2026-09-09T12:00:00.000Z',
        guard_reason: 'provider_retry_floor',
      };
      const client = withErrorResponse(400, {
        error: {
          type: 'validation_error',
          code,
          message: 'Recipient cooldown',
          details,
          feedback: { endpoint: '/v1/feedback', method: 'POST' },
        },
      });
      await expect(client.messages.list()).rejects.toMatchObject({
        status: 400,
        code,
        nextAllowedAt: details.next_allowed_at,
        guardReason: details.guard_reason,
        rawBody: { details },
      });
    },
  );
  it('keeps legacy listen-session access typed and safe for unrelated cooldown errors', () => {
    const error = new TyxterApiError(400, {
      type: 'validation_error',
      code: 'recipient_duplicate_message',
      message: 'Pending',
      details: { next_allowed_at: null },
    });
    expectTypeOf(error.details?.active_session.id).toEqualTypeOf<string | undefined>();
    expectTypeOf(error.body.details?.active_session.id).toEqualTypeOf<string | undefined>();
    const body: TyxterErrorBody = error.body;
    const response: TyxterErrorResponse = { error: body };
    expectTypeOf(body.details?.active_session.id).toEqualTypeOf<string | undefined>();
    expect(error.details?.active_session.id).toBeUndefined();
    expect(error.body.details?.active_session.id).toBeUndefined();
    expect(body.details?.active_session.id).toBeUndefined();
    expect(response.error.details?.active_session.id).toBeUndefined();
    expect(error.nextAllowedAt).toBeNull();
    expect(error.rawBody.details).toEqual({ next_allowed_at: null });
  });
  it('throws TyxterApiError with structured fields on Tyxter error response', async () => {
    const client = withErrorResponse(429, {
      error: {
        type: 'rate_limited',
        code: 'transcription_retry_rate_limited',
        message: 'Wait before replaying this retry command.',
        retry_after_ms: 60_000,
        request_id: 'req_123',
        trace_id: 'trc_456',
      },
    });

    try {
      await client.messages.list();
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TyxterApiError);
      const apiErr = err as TyxterApiError;
      expect(apiErr.status).toBe(429);
      expect(apiErr.type).toBe('rate_limited');
      expect(apiErr.code).toBe('transcription_retry_rate_limited');
      expect(apiErr.message).toBe('Wait before replaying this retry command.');
      expect(apiErr.retryAfterMs).toBe(60_000);
      expect(apiErr.retryable).toBeUndefined();
      expect(apiErr.requestId).toBe('req_123');
      expect(apiErr.traceId).toBe('trc_456');
      expect(apiErr.name).toBe('TyxterApiError');
      expect(apiErr.details).toBeUndefined();
    }
  });

  it('exposes bounded listen-session conflict details while preserving the original body', async () => {
    const response = {
      error: {
        type: 'conflict',
        code: 'webhook_listen_session_active_exists',
        message: 'A production webhook listen session is already active for this environment.',
        details: {
          active_session: {
            id: 'wls_123',
            expires_at: '2026-05-29T13:05:00.000Z',
            created_at: '2026-05-29T13:00:00.000Z',
          },
        },
        newer_server_field: 'retained',
      },
    };
    const client = withErrorResponse(409, response);

    try {
      await client.messages.list();
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TyxterApiError);
      const apiErr = err as TyxterApiError;
      expect(apiErr.details).toEqual(response.error.details);
      expect(apiErr.body).toEqual(response.error);
      expect(apiErr.rawBody).toEqual(response.error);
      expect(apiErr.body.details?.active_session.id).toBe('wls_123');
    }
  });

  it('exposes the rental order of an approval-required 409 and keeps the legacy views', async () => {
    const order = {
      id: 'pno_1',
      approval_url: 'https://app.tyxter.test/phone-number-orders/approve?order_id=pno_1',
      expires_at: '2026-10-14T15:00:00.000Z',
    };
    const response = {
      error: {
        type: 'conflict',
        code: 'phone_number_rental_approval_required',
        message: 'An owner or admin must approve this rental.',
        feedback: { endpoint: '/v1/feedback', method: 'POST' },
        details: { order },
      },
    } as const;
    const client = withErrorResponse(409, response);

    const err = await client.messages.list().catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(TyxterApiError);
    const apiErr = err as TyxterApiError;
    expectTypeOf(apiErr.rentalOrder?.approval_url).toEqualTypeOf<string | undefined>();
    expect(apiErr.rentalOrder).toEqual(order);
    expect(apiErr.rawBody).toEqual(response.error);
    expect(apiErr.body.feedback).toEqual({ endpoint: '/v1/feedback', method: 'POST' });
    // The listen-session and cooldown views stay empty for this family.
    expect(apiErr.details).toBeUndefined();
    expect(apiErr.body).not.toHaveProperty('details');
    expect(apiErr.nextAllowedAt).toBeUndefined();
    expect(apiErr.guardReason).toBeUndefined();

    // The view is tied to the code and the variant: the same shape under
    // another code, the code without details, or another variant exposes nothing.
    expect(
      new TyxterApiError(409, { ...response.error, code: 'phone_number_order_expired' })
        .rentalOrder,
    ).toBeUndefined();
    const { details: _details, ...withoutDetails } = response.error;
    expect(new TyxterApiError(409, withoutDetails).rentalOrder).toBeUndefined();
    expect(
      new TyxterApiError(409, {
        ...response.error,
        details: {
          active_session: {
            id: 'wls_1',
            expires_at: order.expires_at,
            created_at: order.expires_at,
          },
        },
      }).rentalOrder,
    ).toBeUndefined();
  });

  it('preserves the suspended-phone refusal from POST /v1/messages for an SDK sender', async () => {
    const client = withErrorResponse(403, {
      error: {
        type: 'authorization_error',
        code: 'phone_service_suspended',
        message: 'Phone service is suspended until management coverage is funded.',
        request_id: 'req_phone_service',
        trace_id: 'trc_phone_service',
      },
    });

    await expect(
      client.messages.create({
        channel: 'whatsapp',
        sender: { type: 'whatsapp_phone_number', id: 'pn_suspended' },
        recipient: { type: 'phone_e164', id: '+5511999999999' },
        message: { type: 'text', text: { body: 'blocked before provider work' } },
      }),
    ).rejects.toMatchObject({
      name: 'TyxterApiError',
      status: 403,
      type: 'authorization_error',
      code: 'phone_service_suspended',
      traceId: 'trc_phone_service',
    });
  });

  it('parses the unmatched-route 404 envelope, discovery pointer included', async () => {
    // an integrating agent that guesses a path used to get NestJS's raw
    // `{message,error,statusCode}` body, which `parseApiError` cannot recognize —
    // so a wrong path surfaced as a bare Error with no `code` to branch on. The
    // API now envelopes it, and the additive `discovery` pointer arrives intact
    // because `parseApiError` hands the whole `error` object to the constructor —
    // declared here, and tolerated by `TyxterErrorBody`'s index signature on any
    // SDK build that predates the declaration.
    const client = withErrorResponse(404, {
      error: {
        type: 'not_found',
        code: 'route_not_found',
        message: 'No route matches GET /v1/does-not-exist.',
        request_id: 'req_404',
        trace_id: 'trc_404',
        discovery: { openapi: '/openapi.json', well_known: '/.well-known/tyxter.json' },
      },
    });

    try {
      await client.messages.list();
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TyxterApiError);
      const apiErr = err as TyxterApiError;
      expect(apiErr.status).toBe(404);
      expect(apiErr.type).toBe('not_found');
      expect(apiErr.code).toBe('route_not_found');
      expect(apiErr.message).toBe('No route matches GET /v1/does-not-exist.');
      expect(apiErr.requestId).toBe('req_404');
      expect(apiErr.traceId).toBe('trc_404');
      expect(apiErr.body.discovery).toEqual({
        openapi: '/openapi.json',
        well_known: '/.well-known/tyxter.json',
      });
    }
  });

  it('throws plain Error when response body is not a Tyxter error shape', async () => {
    const client = withErrorResponse(500, { message: 'Internal server error' });

    try {
      await client.messages.list();
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).not.toBeInstanceOf(TyxterApiError);
      expect(err).toBeInstanceOf(Error);
    }
  });

  it.each([false, undefined] as const)(
    'preserves the payment stop hint %s without synthesizing a legacy policy',
    async (retryable) => {
      const client = withErrorResponse(402, {
        error: {
          type: 'payment_required',
          code: 'credit_balance_exhausted',
          message: 'Credit balance exhausted.',
          details: {
            top_up_url: 'https://app.example.test/p/project/billing?organization_id=org_1',
            reachable_routes: [{ method: 'GET', path: '/v1/billing/balance' }],
          },
          ...(retryable === undefined ? {} : { retryable }),
          request_id: 'req_789',
          trace_id: 'trc_abc',
        },
      });

      try {
        await client.messages.list();
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(TyxterApiError);
        const apiErr = err as TyxterApiError;
        expect(apiErr.status).toBe(402);
        expect(apiErr.type).toBe('payment_required');
        expect(apiErr.code).toBe('credit_balance_exhausted');
        expect(apiErr.retryable).toBe(retryable);
        expect(apiErr.rawBody.details).toEqual({
          top_up_url: 'https://app.example.test/p/project/billing?organization_id=org_1',
          reachable_routes: [{ method: 'GET', path: '/v1/billing/balance' }],
        });
        expect(apiErr.retryAfterMs).toBeUndefined();
      }
    },
  );
});

describe('non-JSON responses', () => {
  function withRawResponse(status: number, body: string, contentType: string) {
    const fetchImpl = vi.fn(async () => {
      return new Response(body, { status, headers: { 'content-type': contentType } });
    }) as unknown as typeof fetch;
    return new Tyxter({
      apiKey: 'tx_sandbox_aaaaaaaaaaaaaaaaaaaaaaaa',
      baseUrl: 'http://test',
      fetch: fetchImpl,
    });
  }

  it('throws a TyxterApiError with status and retryable for a non-JSON 502 page', async () => {
    const client = withRawResponse(
      502,
      '<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1></body></html>',
      'text/html',
    );
    const err = await client.messages.list().catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(TyxterApiError);
    if (!(err instanceof TyxterApiError)) throw err;
    expect(err.status).toBe(502);
    expect(err.code).toBe('non_json_response');
    expect(err.type).toBe('service_unavailable');
    expect(err.retryable).toBe(true);
    expect(err.message).toContain('HTTP 502');
    expect(err.message).toContain('text/html');
  });

  it('marks a non-JSON 429 as retryable', async () => {
    const client = withRawResponse(429, 'slow down', 'text/plain');
    const err = await client.messages.list().catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(TyxterApiError);
    if (!(err instanceof TyxterApiError)) throw err;
    expect(err.status).toBe(429);
    expect(err.type).toBe('rate_limited');
    expect(err.retryable).toBe(true);
  });

  it('keeps the JSON error envelope path unchanged', async () => {
    const client = withRawResponse(
      503,
      JSON.stringify({ error: { type: 'service_unavailable', code: 'down', message: 'Down', retryable: true } }),
      'application/json',
    );
    const err = await client.messages.list().catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(TyxterApiError);
    if (!(err instanceof TyxterApiError)) throw err;
    expect(err.status).toBe(503);
    expect(err.message).toBe('Down');
    expect(err.retryable).toBe(true);
  });

  it('throws a clear Error when a successful response is not JSON', async () => {
    const client = withRawResponse(200, '<html>ok</html>', 'text/html');
    const err = await client.messages.list().catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(TyxterApiError);
    expect((err as Error).message).toContain('non-JSON body');
  });

  it('applies the same handling to PublicHttpClient', async () => {
    const { PublicHttpClient } = await import('./client.js');
    const fetchImpl = vi.fn(async () => {
      return new Response('<html>bad gateway</html>', {
        status: 502,
        headers: { 'content-type': 'text/html' },
      });
    }) as unknown as typeof fetch;
    const client = new PublicHttpClient({ baseUrl: 'http://test', fetchImpl, defaultTimeoutMs: 1000 });
    const err = await client.request('GET', '/x').catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(TyxterApiError);
    if (!(err instanceof TyxterApiError)) throw err;
    expect(err.status).toBe(502);
    expect(err.retryable).toBe(true);
  });
});
