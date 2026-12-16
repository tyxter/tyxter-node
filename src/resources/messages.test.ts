import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Tyxter } from '../client.js';
import {
  WhatsAppMessage,
  type InteractiveCarouselMessagePayload,
  type InteractiveCtaUrlMessagePayload,
  type DryRunVerdict,
  type MessageResponse,
} from '../index.js';

type CapturedCall = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
};

/**
 * A client over a capturing `fetch`. It answers `responseBody`, or `dryRunBody`
 * to a request with the dry-run header, as the API does for a send.
 */
function withCapture(
  responseBody: unknown = acceptedMessage(),
  dryRunBody: unknown = sendVerdict(),
) {
  const calls: CapturedCall[] = [];
  const fetchImpl = vi.fn(
    async (
      url: string,
      init: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
        signal?: unknown;
      },
    ) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        headers: init.headers ?? {},
        body: init.body,
      });
      const answer = init.headers?.['tyxter-dry-run'] === 'true' ? dryRunBody : responseBody;
      return new Response(JSON.stringify(answer), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      });
    },
  ) as unknown as typeof fetch;
  const client = new Tyxter({
    apiKey: 'tx_sandbox_aaaaaaaaaaaaaaaaaaaaaaaa',
    baseUrl: 'http://test',
    fetch: fetchImpl,
  });
  return { client, calls };
}

function acceptedMessage() {
  return {
    id: 'msg_1',
    object: 'message',
    status: 'accepted',
    channel: 'whatsapp',
    environment: 'sandbox',
    template_id: null,
    template_version_id: null,
    template_version: null,
    created_at: '2026-04-29T12:00:00Z',
    trace_id: 'trc_1',
  };
}

function sendVerdict() {
  return {
    object: 'dry_run',
    dry_run: true,
    result: 'would_succeed',
    operation: 'messages.create',
    environment: 'sandbox',
    trace_id: 'trc_1',
    message: { channel: 'whatsapp', recipient: { type: 'phone_e164', id: '+5511999999999' } },
  };
}

describe('MessagesResource', () => {
  it('POSTs create payloads and forwards idempotency headers', async () => {
    const { client, calls } = withCapture();
    await client.messages.create(
      {
        channel: 'whatsapp',
        sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
        recipient: { type: 'phone_e164', id: '+5511999999999' },
        message: {
          type: 'template',
          template: {
            name: 'order_shipped',
            language: 'pt_BR',
            variables: { customer_name: 'Ana' },
          },
        },
      },
      { idempotencyKey: 'idem_1', traceId: 'trc_client' },
    );

    expect(calls[0]?.url).toBe('http://test/v1/messages');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem_1');
    expect(calls[0]?.headers['tyxter-trace-id']).toBe('trc_client');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: {
        type: 'template',
        template: { name: 'order_shipped' },
      },
    });
  });

  it('posts the README raw builder request built with the package-entry WhatsAppMessage', async () => {
    const { client, calls } = withCapture();
    await client.messages.create(
      WhatsAppMessage.text({
        from: 'phone_number_id',
        to: '+5511999999999',
        body: 'Built with the SDK payload builder.',
      }),
    );

    expect(calls[0]?.url).toBe('http://test/v1/messages');
    expect(calls[0]?.method).toBe('POST');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: { type: 'text', text: { body: 'Built with the SDK payload builder.' } },
    });
  });

  it('sends the Tyxter-Dry-Run header for dryRun, with the input unchanged, and returns the verdict', async () => {
    const dryRunAnswer = {
      object: 'dry_run',
      dry_run: true,
      result: 'would_succeed',
      operation: 'messages.create',
      environment: 'sandbox',
      trace_id: 'trc_1',
      message: { channel: 'whatsapp', recipient: { type: 'phone_e164', id: '+5511999999999' } },
    };
    const { client, calls } = withCapture(acceptedMessage(), dryRunAnswer);
    const input = WhatsAppMessage.text({
      from: 'phone_number_id',
      to: '+5511999999999',
      body: 'Would this send?',
    });

    const result = await client.messages.create(input, {
      dryRun: true,
      idempotencyKey: 'idem_dry',
      traceId: 'trc_dry',
    });

    expectTypeOf(result).toEqualTypeOf<DryRunVerdict>();
    expect(result).toEqual(dryRunAnswer);
    expect(calls[0]?.url).toBe('http://test/v1/messages');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['tyxter-dry-run']).toBe('true');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem_dry');
    expect(calls[0]?.headers['tyxter-trace-id']).toBe('trc_dry');
    expect(calls[0]?.body).toBe(JSON.stringify(input));
    expect(input).not.toHaveProperty('dry_run');
  });

  it('sends the input unchanged and no dry-run header without dryRun or with dryRun: false', async () => {
    const { client, calls } = withCapture();
    const input = WhatsAppMessage.text({
      from: 'phone_number_id',
      to: '+5511999999999',
      body: 'A real send.',
    });

    const withoutOption = await client.messages.create(input);
    const withFalse = await client.messages.create(input, { dryRun: false });
    const withIdempotency = await client.messages.create(input, { idempotencyKey: 'idem_real' });

    expectTypeOf(withoutOption).toEqualTypeOf<MessageResponse>();
    expectTypeOf(withFalse).toEqualTypeOf<MessageResponse>();
    expectTypeOf(withIdempotency).toEqualTypeOf<MessageResponse>();
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.body).toBe(JSON.stringify(input));
      expect(call.headers).not.toHaveProperty('tyxter-dry-run');
    }
  });

  it('types a run-time dryRun as either answer and sends the header only when it is true', async () => {
    const { client, calls } = withCapture();
    const input = WhatsAppMessage.text({
      from: 'phone_number_id',
      to: '+5511999999999',
      body: 'x',
    });

    for (const dryRun of [true, false]) {
      const result = await client.messages.create(input, { dryRun });
      expectTypeOf(result).toEqualTypeOf<MessageResponse | DryRunVerdict>();
    }

    expect(calls.map((call) => call.headers['tyxter-dry-run'])).toEqual(['true', undefined]);
    for (const call of calls) expect(call.body).toBe(JSON.stringify(input));
  });

  it('refuses an untyped non-boolean dryRun before any request, never as a plain send', async () => {
    const { client, calls } = withCapture();
    const input = WhatsAppMessage.text({
      from: 'phone_number_id',
      to: '+5511999999999',
      body: 'x',
    });

    // A JavaScript caller passing `process.env.DRY_RUN` or `1`: `'false'` must not
    // become a send, so no non-boolean value reaches the API.
    for (const dryRun of ['true', 'false', 1]) {
      await expect(
        client.messages.create(input, { dryRun } as unknown as { dryRun: true }),
      ).rejects.toBeInstanceOf(TypeError);
    }

    expect(calls).toHaveLength(0);
  });

  it('forwards dryRun through every send helper', async () => {
    const { client, calls } = withCapture();
    const base = {
      channel: 'whatsapp' as const,
      sender: { type: 'whatsapp_phone_number' as const, id: 'phone_number_id' },
      recipient: { type: 'phone_e164' as const, id: '+5511999999999' },
    };
    const dryRun = { dryRun: true } as const;

    const results = [
      await client.messages.sendText({ ...base, text: { body: 'hello' } }, dryRun),
      await client.messages.sendTemplate(
        { ...base, template: { name: 'order_shipped', language: 'pt_BR' } },
        dryRun,
      ),
      await client.messages.sendMedia(
        { ...base, media: { kind: 'image', link: 'https://example.com/a.png' } },
        dryRun,
      ),
      await client.messages.sendInteractive(
        {
          ...base,
          interactive: {
            type: 'button',
            body: { text: 'Choose one' },
            action: { buttons: [{ type: 'reply', reply: { id: 'yes', title: 'Yes' } }] },
          },
        },
        dryRun,
      ),
      await client.messages.sendFlow(
        {
          ...base,
          flow: {
            type: 'flow',
            body: { text: 'Complete signup' },
            action: {
              name: 'flow',
              parameters: { flow_id: 'flow_123', flow_token: 'token_123', flow_cta: 'Start' },
            },
          },
        },
        dryRun,
      ),
      await client.messages.sendText(
        {
          channel: 'instagram',
          sender: { type: 'instagram_account', id: 'ig_business_1' },
          recipient: { type: 'instagram_user', id: 'igsid_123' },
          text: { body: 'hello instagram' },
        },
        dryRun,
      ),
    ];
    expectTypeOf(results[0]!).toEqualTypeOf<DryRunVerdict>();
    await client.messages.sendText({ ...base, text: { body: 'real' } });

    const sent = calls.map((call) => ({
      header: call.headers['tyxter-dry-run'],
      body: JSON.parse(call.body ?? '{}') as { message: { type: string } },
    }));
    expect(sent.map(({ header, body }) => [body.message.type, header])).toEqual([
      ['text', 'true'],
      ['template', 'true'],
      ['media', 'true'],
      ['interactive', 'true'],
      ['flow', 'true'],
      ['text', 'true'],
      ['text', undefined],
    ]);
    for (const { body } of sent) expect(body).not.toHaveProperty('dry_run');
  });

  it('forwards dryRun through every WhatsApp and Instagram facade helper', async () => {
    const { client, calls } = withCapture();
    const to = { from: 'phone_number_id', to: '+5511999999999' };
    const dryRun = { dryRun: true } as const;

    const textResult = await client.whatsapp.sendText({ ...to, body: 'hello' }, dryRun);
    await client.whatsapp.sendMedia(
      { ...to, media: { kind: 'image', link: 'https://example.com/a.png' } },
      dryRun,
    );
    await client.whatsapp.sendAudioFromText(
      {
        ...to,
        tts: { type: 'tts', provider: 'openai', voice: 'alloy', language: 'en', text: 'Hi.' },
      },
      dryRun,
    );
    await client.whatsapp.sendTemplate({ ...to, name: 'order_shipped', language: 'pt_BR' }, dryRun);
    await client.whatsapp.sendInteractive(
      {
        ...to,
        interactive: {
          type: 'button',
          body: { text: 'Choose one' },
          action: { buttons: [{ type: 'reply', reply: { id: 'yes', title: 'Yes' } }] },
        },
      },
      dryRun,
    );
    await client.whatsapp.sendFlow(
      {
        ...to,
        flow: {
          type: 'flow',
          body: { text: 'Complete signup' },
          action: {
            name: 'flow',
            parameters: { flow_id: 'flow_123', flow_token: 'token_123', flow_cta: 'Start' },
          },
        },
      },
      dryRun,
    );
    await client.instagram.sendText({ accountId: 'ig_1', userId: 'igsid_1', body: 'hi' }, dryRun);
    await client.instagram.sendMedia(
      {
        accountId: 'ig_1',
        userId: 'igsid_1',
        media: { kind: 'image', link: 'https://example.com/a.png' },
      },
      dryRun,
    );
    const realResult = await client.whatsapp.sendText({ ...to, body: 'real' });

    expectTypeOf(textResult).toEqualTypeOf<DryRunVerdict>();
    expectTypeOf(realResult).toEqualTypeOf<MessageResponse>();
    const sent = calls.map((call) => ({
      header: call.headers['tyxter-dry-run'],
      body: JSON.parse(call.body ?? '{}') as { channel: string; message: { type: string } },
    }));
    expect(sent.map(({ header, body }) => [body.channel, body.message.type, header])).toEqual([
      ['whatsapp', 'text', 'true'],
      ['whatsapp', 'media', 'true'],
      ['whatsapp', 'media', 'true'],
      ['whatsapp', 'template', 'true'],
      ['whatsapp', 'interactive', 'true'],
      ['whatsapp', 'flow', 'true'],
      ['instagram', 'text', 'true'],
      ['instagram', 'media', 'true'],
      ['whatsapp', 'text', undefined],
    ]);
    for (const { body } of sent) expect(body).not.toHaveProperty('dry_run');
  });

  it('provides typed helpers for every launch transport message branch', async () => {
    const { client, calls } = withCapture();

    await client.messages.sendText({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      text: { body: 'hello' },
    });
    await client.messages.sendMedia({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      media: { kind: 'audio', link: 'https://example.com/voice.ogg' },
    });
    await client.messages.sendInteractive({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      interactive: {
        type: 'button',
        body: { text: 'Choose one' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'yes', title: 'Yes' } },
            { type: 'reply', reply: { id: 'no', title: 'No' } },
          ],
        },
      },
    });
    await client.messages.sendFlow({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      flow: {
        type: 'flow',
        body: { text: 'Complete signup' },
        action: {
          name: 'flow',
          parameters: {
            flow_id: 'flow_123',
            flow_token: 'token_123',
            flow_cta: 'Start',
          },
        },
      },
    });
    await client.messages.sendText({
      channel: 'instagram',
      sender: { type: 'instagram_account', id: 'ig_business_1' },
      recipient: { type: 'instagram_user', id: 'igsid_123' },
      text: { body: 'hello instagram' },
    });
    await client.messages.sendText({
      channel: 'whatsapp_channel',
      sender: { type: 'whatsapp_channel', id: 'wa_channel_1' },
      recipient: { type: 'whatsapp_channel_audience', id: 'followers' },
      text: { body: 'channel update' },
    });

    const bodies = calls.map(
      (call) => JSON.parse(call.body ?? '{}') as { channel: string; message: { type: string } },
    );
    expect(bodies.map((body) => body.message.type)).toEqual([
      'text',
      'media',
      'interactive',
      'flow',
      'text',
      'text',
    ]);
    expect(bodies[1]).toMatchObject({
      channel: 'whatsapp',
      message: { type: 'media', media: { kind: 'audio' } },
    });
    expect(bodies[2]).toMatchObject({
      channel: 'whatsapp',
      message: {
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: 'Choose one' },
          action: {
            buttons: [
              { type: 'reply', reply: { id: 'yes', title: 'Yes' } },
              { type: 'reply', reply: { id: 'no', title: 'No' } },
            ],
          },
        },
      },
    });
    expect(bodies.at(-2)).toMatchObject({
      channel: 'instagram',
      sender: { type: 'instagram_account', id: 'ig_business_1' },
      recipient: { type: 'instagram_user', id: 'igsid_123' },
    });
    expect(bodies.at(-1)).toMatchObject({
      channel: 'whatsapp_channel',
      sender: { type: 'whatsapp_channel', id: 'wa_channel_1' },
      recipient: { type: 'whatsapp_channel_audience', id: 'followers' },
    });
  });

  it('provides channel facades that post channel-native message payloads', async () => {
    const { client, calls } = withCapture();

    await client.whatsapp.sendText(
      {
        from: 'phone_number_id',
        to: '+5511999999999',
        body: 'hello',
      },
      { idempotencyKey: 'idem_whatsapp', traceId: 'trc_whatsapp' },
    );
    await client.whatsapp.sendMedia({
      from: 'phone_number_id',
      to: '+5511999999999',
      media: { kind: 'audio', link: 'https://example.com/voice.ogg' },
    });
    await client.whatsapp.sendAudioFromText({
      from: 'phone_number_id',
      to: '+5511999999999',
      tts: {
        type: 'tts',
        provider: 'elevenlabs',
        text: 'Your order is ready for pickup.',
        voice: 'voice_1',
        language: 'en-US',
      },
      metadata: { order_id: 'ord_123' },
    });
    await client.whatsapp.sendTemplate({
      from: 'phone_number_id',
      to: '+5511999999999',
      name: 'winter_coupon',
      language: 'en_US',
      components: [
        {
          type: 'button',
          sub_type: 'copy_code',
          index: 0,
          parameters: [{ type: 'coupon_code', coupon_code: 'WINTER25' }],
        },
      ],
    });
    await client.whatsapp.sendInteractive({
      from: 'phone_number_id',
      to: '+5511999999999',
      interactive: {
        type: 'button',
        body: { text: 'Choose one' },
        action: {
          buttons: [{ type: 'reply', reply: { id: 'yes', title: 'Yes' } }],
        },
      },
    });
    await client.whatsapp.sendFlow({
      from: 'phone_number_id',
      to: '+5511999999999',
      flow: {
        type: 'flow',
        body: { text: 'Complete signup' },
        action: {
          name: 'flow',
          parameters: {
            flow_id: 'flow_123',
            flow_token: 'token_123',
            flow_cta: 'Start',
          },
        },
      },
    });
    await client.instagram.sendText({
      accountId: 'ig_business_account_id',
      userId: 'igsid_123',
      body: 'thanks for your DM',
    });
    await client.instagram.sendMedia({
      accountId: 'ig_business_account_id',
      userId: 'igsid_123',
      media: { kind: 'image', link: 'https://example.com/story-reply.png' },
    });
    await client.whatsappChannels.publishText({
      channelId: 'wa_channel_1',
      body: 'new update',
    });
    await client.whatsappChannels.publishMedia({
      channelId: 'wa_channel_1',
      media: { kind: 'image', link: 'https://example.com/update.png' },
    });

    expect(calls[0]?.url).toBe('http://test/v1/messages');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem_whatsapp');
    expect(calls[0]?.headers['tyxter-trace-id']).toBe('trc_whatsapp');
    const bodies = calls.map(
      (call) =>
        JSON.parse(call.body ?? '{}') as {
          channel: string;
          sender: { type: string; id: string };
          recipient: { type: string; id: string };
          message: { type: string };
        },
    );
    expect(bodies.map((body) => `${body.channel}:${body.message.type}`)).toEqual([
      'whatsapp:text',
      'whatsapp:media',
      'whatsapp:media',
      'whatsapp:template',
      'whatsapp:interactive',
      'whatsapp:flow',
      'instagram:text',
      'instagram:media',
      'whatsapp_channel:text',
      'whatsapp_channel:media',
    ]);
    expect(bodies[0]).toMatchObject({
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
    });
    expect(bodies[2]).toMatchObject({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: {
        type: 'media',
        media: {
          kind: 'audio',
          source: {
            type: 'tts',
            provider: 'elevenlabs',
            text: 'Your order is ready for pickup.',
            voice: 'voice_1',
            language: 'en-US',
          },
        },
      },
      metadata: { order_id: 'ord_123' },
    });
    expect(bodies[3]).toMatchObject({
      message: {
        type: 'template',
        template: {
          name: 'winter_coupon',
          language: 'en_US',
          components: [
            {
              type: 'button',
              sub_type: 'copy_code',
              index: 0,
              parameters: [{ type: 'coupon_code', coupon_code: 'WINTER25' }],
            },
          ],
        },
      },
    });
    expect(bodies[6]).toMatchObject({
      sender: { type: 'instagram_account', id: 'ig_business_account_id' },
      recipient: { type: 'instagram_user', id: 'igsid_123' },
    });
    expect(bodies[8]).toMatchObject({
      sender: { type: 'whatsapp_channel', id: 'wa_channel_1' },
      recipient: { type: 'whatsapp_channel_audience', id: 'followers' },
    });
  });

  it('forwards true and false WhatsApp voice-note intent unchanged', async () => {
    const { client, calls } = withCapture();

    await client.whatsapp.sendMedia({
      from: 'phone_number_id',
      to: '+5511999999999',
      media: { kind: 'audio', link: 'https://example.com/voice-note.ogg', voice: true },
    });
    await client.messages.sendMedia({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      media: { kind: 'audio', link: 'https://example.com/audio.ogg', voice: false },
    });

    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      channel: 'whatsapp',
      message: {
        type: 'media',
        media: { kind: 'audio', link: 'https://example.com/voice-note.ogg', voice: true },
      },
    });
    expect(JSON.parse(calls[1]?.body ?? '{}')).toMatchObject({
      channel: 'whatsapp',
      message: {
        type: 'media',
        media: { kind: 'audio', link: 'https://example.com/audio.ogg', voice: false },
      },
    });
  });

  it('sends the typed native Pix order-details request through the WhatsApp facade', async () => {
    const { client, calls } = withCapture();

    await client.whatsapp.sendInteractive({
      from: 'phone_number_id',
      to: '+5511999999999',
      interactive: {
        type: 'order_details',
        body: { text: 'Review and pay your order.' },
        action: {
          name: 'review_and_pay',
          parameters: {
            reference_id: 'ord_123-20260807',
            type: 'physical-goods',
            payment_type: 'br',
            payment_settings: [
              {
                type: 'pix_dynamic_code',
                pix_dynamic_code: {
                  code: '00020101021226700014br.gov.bcb.pix',
                  merchant_name: 'Tyxter Store',
                  key: '39580525000189',
                  key_type: 'CNPJ',
                },
              },
            ],
            currency: 'BRL',
            total_amount: { value: 1290, offset: 100 },
          },
        },
      },
    });

    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: {
        type: 'interactive',
        interactive: {
          type: 'order_details',
          body: { text: 'Review and pay your order.' },
          action: {
            name: 'review_and_pay',
            parameters: {
              reference_id: 'ord_123-20260807',
              type: 'physical-goods',
              payment_type: 'br',
              payment_settings: [
                {
                  type: 'pix_dynamic_code',
                  pix_dynamic_code: {
                    code: '00020101021226700014br.gov.bcb.pix',
                    merchant_name: 'Tyxter Store',
                    key: '39580525000189',
                    key_type: 'CNPJ',
                  },
                },
              ],
              currency: 'BRL',
              total_amount: { value: 1290, offset: 100 },
            },
          },
        },
      },
    });
  });

  it('sends a typed CTA URL button through the WhatsApp facade', async () => {
    const { client, calls } = withCapture();
    const interactive = {
      type: 'cta_url',
      body: { text: 'Your journal entry is ready.' },
      action: {
        name: 'cta_url',
        parameters: { display_text: 'Read the journal', url: 'https://example.com/journal' },
      },
    } satisfies InteractiveCtaUrlMessagePayload;

    await client.whatsapp.sendInteractive({
      from: 'phone_number_id',
      to: '+5511999999999',
      interactive,
    });

    const body = JSON.parse(calls[0]?.body ?? '{}') as unknown;
    expect(body).toEqual({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: { type: 'interactive', interactive },
    });
  });

  it('sends a typed media carousel through the WhatsApp facade', async () => {
    const { client, calls } = withCapture();
    const interactive = {
      type: 'carousel',
      body: { text: 'Nossos cafés' },
      action: {
        cards: ['classico', 'intenso'].map((name, index) => ({
          card_index: index,
          header: { type: 'image' as const, link: `https://example.com/cafe/${name}.jpg` },
          body: { text: `*${name}*\nR$ 39,90` },
          action: {
            buttons: [
              {
                type: 'quick_reply' as const,
                quick_reply: { id: `choose:${name}`, title: 'Escolher' },
              },
            ],
          },
        })),
      },
    } satisfies InteractiveCarouselMessagePayload;

    await client.whatsapp.sendInteractive({
      from: 'phone_number_id',
      to: '+5511999999999',
      interactive,
    });

    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      message: { type: 'interactive', interactive },
    });
  });

  it('GETs /v1/messages with cursor, status, and payload inclusion filters', async () => {
    const listBody = { object: 'list', data: [], has_more: false, next_cursor: null };
    const { client, calls } = withCapture(listBody);
    await client.messages.list({
      limit: 10,
      starting_after: 'msg_0',
      status: 'failed',
      include: 'payload',
    });

    expect(calls[0]?.url).toBe(
      'http://test/v1/messages?limit=10&starting_after=msg_0&status=failed&include=payload',
    );
    expect(calls[0]?.method).toBe('GET');
  });

  it('serializes a newer-than filter together with the paging cursor', async () => {
    const { client, calls } = withCapture({
      object: 'list',
      data: [],
      has_more: false,
      next_cursor: null,
    });
    await client.messages.list({
      created_after: '2026-10-11T10:00:00.000+03:00',
      starting_after: 'cursor',
    });
    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get('created_after')).toBe('2026-10-11T10:00:00.000+03:00');
    expect(url.searchParams.get('starting_after')).toBe('cursor');
  });

  it('GETs /v1/messages/:id for retrieve', async () => {
    const { client, calls } = withCapture(messageDetail());
    await client.messages.retrieve('msg_123');

    expect(calls[0]?.url).toBe('http://test/v1/messages/msg_123');
    expect(calls[0]?.method).toBe('GET');
  });

  it('POSTs /v1/messages/:id/cancel for cancel', async () => {
    const { client, calls } = withCapture(messageDetail());
    await client.messages.cancel('msg_123');

    expect(calls[0]?.url).toBe('http://test/v1/messages/msg_123/cancel');
    expect(calls[0]?.method).toBe('POST');
  });

  it('requests and retrieves an inbound audio transcription', async () => {
    const transcript = {
      id: 'mtr_123',
      object: 'message_media_transcript',
      message_id: 'msg_123',
      media_asset_id: 'mda_123',
      status: 'pending',
      provider: null,
      model: null,
      language: 'pt',
      text: null,
      duration_seconds: null,
      error_code: null,
      error_message: null,
      trace_id: 'trc_transcript',
      created_at: '2026-08-05T20:00:00Z',
      completed_at: null,
    };
    const { client, calls } = withCapture(transcript);

    await expect(
      client.messages.requestTranscription(
        'msg_123',
        { language: 'pt', prompt: 'Clinic', keywords: ['Ada', 'Ada'] },
        { traceId: 'trc_transcript' },
      ),
    ).resolves.toMatchObject({ id: 'mtr_123', status: 'pending' });
    await expect(client.messages.retrieveTranscription('msg_123')).resolves.toMatchObject({
      id: 'mtr_123',
      status: 'pending',
    });

    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'http://test/v1/messages/msg_123/transcription',
      headers: expect.objectContaining({ 'tyxter-trace-id': 'trc_transcript' }),
    });
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      language: 'pt',
      prompt: 'Clinic',
      keywords: ['Ada', 'Ada'],
    });
    expect(calls[1]).toMatchObject({
      method: 'GET',
      url: 'http://test/v1/messages/msg_123/transcription',
    });
  });

  it('retries a failed inbound audio transcription with required idempotency and optional trace headers', async () => {
    const transcript = {
      id: 'mtr_123',
      object: 'message_media_transcript',
      message_id: 'msg_123',
      media_asset_id: 'mda_123',
      status: 'pending',
      provider: null,
      model: null,
      language: null,
      text: null,
      duration_seconds: null,
      error_code: null,
      error_message: null,
      trace_id: 'trc_retry',
      created_at: '2026-08-09T20:00:00Z',
      completed_at: null,
    };
    const { client, calls } = withCapture(transcript);

    await expect(
      client.messages.retryTranscription(
        'msg_123',
        { language: 'pt', prompt: '', keywords: [] },
        { idempotencyKey: '  idem-retry-1  ', traceId: 'trc_retry' },
      ),
    ).resolves.toMatchObject({ id: 'mtr_123', status: 'pending' });

    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'http://test/v1/messages/msg_123/transcription/retry',
      headers: expect.objectContaining({
        'idempotency-key': 'idem-retry-1',
        'tyxter-trace-id': 'trc_retry',
      }),
    });
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      language: 'pt',
      prompt: '',
      keywords: [],
    });
  });

  it('rejects missing, undefined, or blank retry keys before issuing a request on JavaScript paths', async () => {
    const { client, calls } = withCapture({});
    const invokeFromJavaScript = (args: unknown[]) =>
      Reflect.apply(
        client.messages.retryTranscription,
        client.messages,
        args as Parameters<typeof client.messages.retryTranscription>,
      );
    const invalidCalls: Array<{ label: string; args: unknown[] }> = [
      { label: 'missing options', args: ['msg_123', { language: 'pt' }] },
      { label: 'undefined options', args: ['msg_123', { language: 'pt' }, undefined] },
      {
        label: 'undefined key',
        args: ['msg_123', { language: 'pt' }, { idempotencyKey: undefined }],
      },
      {
        label: 'blank key',
        args: ['msg_123', { language: 'pt' }, { idempotencyKey: ' \t ' }],
      },
    ];

    for (const { label, args } of invalidCalls) {
      await expect(invokeFromJavaScript(args), label).rejects.toThrow(
        'messages.retryTranscription requires a non-blank options.idempotencyKey.',
      );
    }

    expect(calls).toHaveLength(0);
  });

  it('forwards the idempotency key on cancel', async () => {
    const { client, calls } = withCapture(messageDetail());
    await client.messages.cancel('msg_123', { idempotencyKey: 'idem-cancel-1' });

    expect(calls[0]?.url).toBe('http://test/v1/messages/msg_123/cancel');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem-cancel-1');
  });

  it('POSTs /v1/messages/:id/typing for typing and returns the acknowledgement', async () => {
    const { client, calls } = withCapture(typingAck());
    const ack = await client.messages.typing('msg_123');

    expect(calls[0]?.url).toBe('http://test/v1/messages/msg_123/typing');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toBeUndefined();
    expect(ack).toEqual({
      object: 'typing_indicator',
      message_id: 'msg_123',
      status: 'accepted',
    });
  });

  it('never sends an Idempotency-Key on typing — the call persists nothing', async () => {
    const { client, calls } = withCapture(typingAck());
    await client.messages.typing('msg_123');

    expect(calls[0]?.headers['idempotency-key']).toBeUndefined();
  });

  it('forwards the trace id on typing', async () => {
    const { client, calls } = withCapture(typingAck());
    await client.messages.typing('msg_123', { traceId: 'trc_typing_request' });

    expect(calls[0]?.headers['tyxter-trace-id']).toBe('trc_typing_request');
  });
});

function typingAck() {
  return { object: 'typing_indicator', message_id: 'msg_123', status: 'accepted' };
}

function messageDetail() {
  return {
    id: 'msg_123',
    object: 'message',
    direction: 'outbound',
    channel: 'whatsapp',
    type: 'template',
    status: 'accepted',
    environment: 'sandbox',
    sender: { type: 'whatsapp_phone_number', id: 'phone_number_id' },
    recipient: { type: 'phone_e164', id: '+5511999999999' },
    provider: null,
    provider_message_id: null,
    template_name: 'order_shipped',
    metadata: null,
    error_code: null,
    error_message: null,
    trace_id: 'trc_1',
    created_at: '2026-04-29T12:00:00Z',
    updated_at: '2026-04-29T12:00:00Z',
    events: [],
  };
}

describe('reaction requests', () => {
  it.each(['👍', ''])(
    'sends a typed reaction %s with idempotency and trace headers',
    async (emoji) => {
      const { client, calls } = withCapture();
      await client.messages.create(
        {
          channel: 'whatsapp',
          sender: { type: 'whatsapp_phone_number', id: 'phone_a' },
          recipient: { type: 'phone_e164', id: '+5511999999999' },
          message: { type: 'reaction', reaction: { message_id: 'msg_target', emoji } },
        },
        { idempotencyKey: 'reaction-key', traceId: 'trc_reaction' },
      );
      expect(JSON.parse(calls[0]!.body ?? '{}').message).toEqual({
        type: 'reaction',
        reaction: { message_id: 'msg_target', emoji },
      });
      expect(calls[0]?.headers).toMatchObject({
        'idempotency-key': 'reaction-key',
        'tyxter-trace-id': 'trc_reaction',
      });
    },
  );
});

it('preserves reply_to through sendText and sends the idempotency key', async () => {
  const { client, calls } = withCapture();
  await client.messages.sendText(
    {
      channel: 'whatsapp',
      sender: { type: 'whatsapp_phone_number', id: 'phone_a' },
      recipient: { type: 'phone_e164', id: '+5511999999999' },
      text: { body: 'answer' },
      reply_to: { message_id: 'msg_original' },
    },
    { idempotencyKey: 'reply_once' },
  );
  expect(JSON.parse(calls[0]!.body!)).toMatchObject({ reply_to: { message_id: 'msg_original' } });
  expect(calls[0]!.headers['idempotency-key']).toBe('reply_once');
});

describe('WhatsApp quote helpers', () => {
  const base = {
    from: 'phone_a',
    to: '+5511999999999',
    reply_to: { message_id: 'msg_original' },
    metadata: { order_id: 'ord_a' },
  };
  const options = { idempotencyKey: 'reply_once', traceId: 'trc_reply' };
  const cases = [
    ['text', (client: Tyxter) => client.whatsapp.sendText({ ...base, body: 'answer' }, options)],
    [
      'media',
      (client: Tyxter) =>
        client.whatsapp.sendMedia(
          { ...base, media: { kind: 'image', link: 'https://example.com/image.png' } },
          options,
        ),
    ],
    [
      'generated audio',
      (client: Tyxter) =>
        client.whatsapp.sendAudioFromText(
          {
            ...base,
            tts: {
              type: 'tts',
              provider: 'openai',
              text: 'answer',
              voice: 'alloy',
              language: 'en-US',
            },
          },
          options,
        ),
    ],
    [
      'template',
      (client: Tyxter) =>
        client.whatsapp.sendTemplate({ ...base, name: 'hello', language: 'en_US' }, options),
    ],
    [
      'interactive',
      (client: Tyxter) =>
        client.whatsapp.sendInteractive(
          {
            ...base,
            interactive: {
              type: 'button',
              body: { text: 'Choose' },
              action: { buttons: [{ type: 'reply', reply: { id: 'yes', title: 'Yes' } }] },
            },
          },
          options,
        ),
    ],
    [
      'flow',
      (client: Tyxter) =>
        client.whatsapp.sendFlow(
          {
            ...base,
            flow: {
              type: 'flow',
              body: { text: 'Choose' },
              action: {
                name: 'flow',
                parameters: { flow_id: 'flow_a', flow_token: 'token_a', flow_cta: 'Start' },
              },
            },
          },
          options,
        ),
    ],
  ] as const;

  it.each(cases)('preserves reply_to, metadata and request headers for %s', async (_name, send) => {
    const { client, calls } = withCapture();
    await send(client);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      reply_to: base.reply_to,
      metadata: base.metadata,
    });
    expect(calls[0]?.headers).toMatchObject({
      'idempotency-key': options.idempotencyKey,
      'tyxter-trace-id': options.traceId,
    });
  });
});
