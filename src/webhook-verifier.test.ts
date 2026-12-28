import { describe, expect, it } from 'vitest';

import { verifyWebhookSignature } from './webhook-verifier.js';

const sandboxMessageReceived = {
  id: 'evt_sandbox_message_received_123',
  type: 'message.received',
  created_at: '2026-05-21T15:00:00.000Z',
  environment: 'sandbox',
  trace_id: 'trc_sandbox_message_received_123',
  data: {
    message_id: 'msg_sandbox_inbound_123',
    status: 'received',
    channel: 'whatsapp',
    sender: {
      type: 'phone_e164',
      id: '+5511988887777',
      profile_name: 'Sandbox User',
    },
    recipient: { type: 'whatsapp_phone_number', id: 'pn_sandbox_123' },
    provider_message_id: 'sb_wamid_1f7b0c9d4e2a48f3b5c6d7e8f9a0b1c2',
    metadata: { sandbox: true },
    content: {
      type: 'text',
      text: { body: 'Oi, quero marcar uma aula' },
    },
  },
};

const sandboxSignatureVector = {
  secret: 'f7d9a2c04b8e61537a90d4c2e8b5f013c6a7d84592e0b1f3a8c5d6e7f9012345',
  timestamp: '1779375600',
  rawBody: JSON.stringify(sandboxMessageReceived),
  signature: '1b5876a1a85c8e2a1f7e4f93bce85449b29103fe9e19bb088ff4ce792654373e',
};

const currentSignatureVector = {
  ...sandboxSignatureVector,
  rawBody: JSON.stringify({
    ...sandboxMessageReceived,
    data: {
      ...sandboxMessageReceived.data,
      sender: { ...sandboxMessageReceived.data.sender, whatsapp_user_id: null, username: null },
    },
  }),
  signature: '317cf20d09eb924666f738c6dfa53a8cc63898000512932847e7087bc10393a4',
};

describe('verifyWebhookSignature', () => {
  it.each([
    ['historical', sandboxSignatureVector],
    ['current', currentSignatureVector],
  ])('accepts the %s sandbox message.received test vector', (_shape, vector) => {
    expect(
      verifyWebhookSignature({
        ...vector,
        toleranceSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).toBe(true);
  });

  it('rejects the canonical vector when the raw body changes', () => {
    expect(
      verifyWebhookSignature({
        ...sandboxSignatureVector,
        rawBody: `${sandboxSignatureVector.rawBody}\n`,
        toleranceSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).toBe(false);
  });

  it('rejects a non-ASCII signature of digest length without throwing', () => {
    expect(
      verifyWebhookSignature({
        ...sandboxSignatureVector,
        signature: `é${sandboxSignatureVector.signature.slice(1)}`,
        toleranceSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
  ])('rejects a %s signature header without throwing', (_case, signature) => {
    expect(
      verifyWebhookSignature({
        ...sandboxSignatureVector,
        // JavaScript callers pass the framework's header value as it is.
        signature: signature as unknown as string,
        toleranceSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).toBe(false);
  });

  it('rejects timestamps outside the replay tolerance', () => {
    expect(
      verifyWebhookSignature({
        ...sandboxSignatureVector,
        toleranceSeconds: 0,
      }),
    ).toBe(false);
  });
});
