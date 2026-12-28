import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Tyxter, TyxterBootstrap, TyxterApiError } from 'tyxter';
import { TyxterSignInError } from 'tyxter';
import { readSignIn } from 'tyxter/sign-in';
import { verifyWebhookSignature } from 'tyxter/webhook-verifier';

assert.equal(typeof TyxterBootstrap, 'function');
assert.equal(typeof TyxterApiError, 'function');
assert.equal(typeof readSignIn, 'function');
assert.equal(new TyxterSignInError('sign_in_ended', 'x').code, 'sign_in_ended');
console.log('tyxter package: sign-in subpath passed');
const calls = [];
const client = new Tyxter({
  apiKey: 'package-smoke-key',
  fetch: async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ id: 'smoke-account' }), {
      headers: { 'content-type': 'application/json' },
    });
  },
});
assert.equal((await client.account.retrieve()).id, 'smoke-account');
assert.match(calls[0].url, /\/v1\/account$/u);
assert.equal(
  new Headers(calls[0].options.headers).get('authorization'),
  'Bearer package-smoke-key',
);
const secret = 'package-smoke-secret';
const rawBody = '{"type":"message.received"}';
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
assert.equal(verifyWebhookSignature({ secret, rawBody, timestamp, signature }), true);
assert.equal(verifyWebhookSignature({ secret, rawBody: '{}', timestamp, signature }), false);
console.log('tyxter package: root import, HTTP request and webhook subpath passed');
