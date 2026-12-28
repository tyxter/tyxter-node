# Tyxter JavaScript SDK

TypeScript and JavaScript client for the Tyxter Messaging API, with typed resources
and a Node.js webhook signature verifier.

This checkout contains SDK **0.18.0** from source commit
`84791334800702c2960fd53488f6e4b0068ca7e3`. [SOURCE.json](./SOURCE.json) records the selected source
revision and SHA-256 digests of its SDK inputs. Runtime TypeScript files are copied
without modification. Build configuration and repository guidance are generated
for this standalone checkout.

Install the published package in your application:

```sh
pnpm add tyxter
```

Use Node.js 22.12 or newer. The package is ESM.

```ts
import { Tyxter, TyxterApiError } from 'tyxter';

const tyxter = new Tyxter({ apiKey: process.env.TYXTER_API_KEY! });

try {
  const message = await tyxter.whatsapp.sendText(
    {
      from: 'phone_number_id',
      to: '+5511999999999',
      body: 'Your order is ready.',
    },
    { idempotencyKey: crypto.randomUUID() },
  );
  console.log(message.id);
} catch (error) {
  if (error instanceof TyxterApiError) {
    console.error(error.code, error.requestId, error.traceId);
  }
  throw error;
}
```

Keep the same idempotency key when retrying the same write. The client accepts
`baseUrl`, `fetch` and `defaultTimeoutMs` options; the default API URL is
`https://api.tyxter.com` and the default timeout is 30 seconds. The client does
not automatically retry requests. Use `TyxterApiError.retryAfterMs` when the API
provides a retry delay, and handle transport errors separately.

The client uses the first credential it finds: `apiKey` in code, `TYXTER_API_KEY`,
then (beta) the sign-in that `tyxter login` stored on this computer. The option
`apiKey` is `string | undefined` for that reason. A key that is passed never becomes
the one in the environment: a blank one is sent and refused, and so is `undefined`
while `TYXTER_API_KEY` is set. An empty `TYXTER_API_KEY` counts as not set. A
sign-in renews itself. There is one exception to the rule above: when the API answers
a sign-in with 401 `sign_in_token_invalid`, which it does before reading the request,
the client renews that sign-in and sends the request once more. It never sends it under
another login. Without a usable sign-in a request throws a `TyxterSignInError`, whose
message says what to do.

When a proxy or CDN answers with a page that is not JSON, the client throws a
`TyxterApiError` with the HTTP `status` and `code` `'non_json_response'`. That
answer does not say whether Tyxter processed the request, even when its status is
2xx: retry a write only with the same idempotency key.

For approved WhatsApp templates:

```ts
await tyxter.whatsapp.sendTemplate(
  {
    from: 'phone_number_id',
    to: '+5511999999999',
    name: 'order_ready',
    language: 'en_US',
    variables: { '1': 'ORD-123' },
  },
  { idempotencyKey: crypto.randomUUID() },
);
```

Explore the exported types and resource methods in [src/index.ts](./src/index.ts),
or consult the [Tyxter documentation](https://tyxter.com/docs).

The verifier is also available as a dedicated package export. Preserve the
unparsed request body when verifying a webhook:

```ts
import { verifyWebhookSignature } from 'tyxter/webhook-verifier';

const valid = verifyWebhookSignature({
  secret: webhookSecret,
  timestamp: timestampHeader,
  signature: signatureHeader,
  rawBody: rawRequestBody,
});
```

It verifies HMAC-SHA256 over `timestamp.rawBody` and rejects timestamps outside
the default five-minute tolerance. Reject an invalid signature before processing
the event.

To build and check this source checkout, use pnpm 11.20.0:

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm pack
```

Portable tests cover SDK resource requests, error parsing, message builders and
webhook verification. Canonical API/error/webhook parity and route-coverage checks
run in the development monorepo and are excluded from this checkout because they
depend on private workspace packages. The Salvy documentation-discoverability
test also stays there because it checks the canonical monorepo README. Passing
these portable tests does not establish full API conformance.

Canonical implementation and full contract checks remain in the development monorepo.
This repository builds and publishes `tyxter` through GitHub Actions. See [MIGRATION.md](./MIGRATION.md) when upgrading from `@tyxter/sdk-js`.
Report bugs or propose changes through [public issues](https://github.com/tyxter/tyxter-node/issues);
see [CONTRIBUTING.md](./CONTRIBUTING.md). Release notes are in
[CHANGELOG.md](./CHANGELOG.md). The SDK is [MIT licensed](./LICENSE).
