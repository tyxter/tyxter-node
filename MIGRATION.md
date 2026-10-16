# Migrate to tyxter

The JavaScript/TypeScript SDK is published as `tyxter` starting with 0.11.0.
The public repository remains [tyxter/tyxter-node](https://github.com/tyxter/tyxter-node).

Replace the dependency:

```sh
pnpm remove @tyxter/sdk-js
pnpm add tyxter
```

Change imports from `@tyxter/sdk-js` to `tyxter`, including the webhook subpath:

```ts
import { Tyxter, TyxterBootstrap, TyxterApiError } from 'tyxter';
import { verifyWebhookSignature } from 'tyxter/webhook-verifier';
```

The rename preserves the SDK API, ESM format, Node requirement and webhook
signature scheme. Keep your API keys, base URL and existing idempotency keys.
Consult the changelog for changes since your installed version.

Existing `@tyxter/sdk-js` releases remain installable. New SDK releases use
`tyxter`; the old package receives a migration notice after the new package's
registry installation has been verified.
