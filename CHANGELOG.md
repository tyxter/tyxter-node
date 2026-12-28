# Changelog

All notable changes to `tyxter` (formerly `@tyxter/sdk-js`) are documented here. The format is based
on Keep a Changelog, and versions follow semver — while the package is `0.x`,
minor bumps may carry additive surface and patch bumps are fixes only.

This TypeScript / JavaScript SDK is the **canonical** Tyxter SDK. The Python
SDK is released independently and can lag its route surface or version.

Releases publish from a `sdk-js-v<version>` git tag via npm Trusted Publishing.
A version bump alone publishes nothing.

## [Unreleased]

## [0.18.0] — 2026-12-28

### Added

- Beta: `apiKey` is optional. Without it, the client uses the key in
  `TYXTER_API_KEY`, which earlier versions did not read, and then the sign-in that
  `tyxter login` stored on this computer, which it renews by itself. A key passed in
  code wins. A passed key that is blank is refused as before, and so is `undefined`
  while `TYXTER_API_KEY` is set. When there is no usable credential, the request
  throws a `TyxterSignInError` that says what to do; it is not a `TyxterApiError`.
  When the API refuses the token of a sign-in, the client renews it and sends that
  one request again; it never repeats a request for any other reason, nor under a
  login that took the place of its own. The `tyxter/sign-in` entry point is what the
  Tyxter CLI uses to store it.
- Beta: the `message` of a template send's `DryRunVerdict` has an optional
  `template_content`: the approved header, body, footer and buttons with the
  request's values substituted. It does not predict Meta's delivery.
- Beta: the `message` of a template send's `DryRunVerdict` has an optional
  `cost_estimate`: Tyxter's fee for that one message (`unit_amount_brl`,
  `currency`, `meter_id`, `rate_card_id`) with your plan discount. It does not
  subtract prepaid message packages or include what Meta charges. It is `null`
  when no usable price exists; the verdict is the same.
- `ProviderConnectionOperationErrorCode` has two more values,
  `instagram_messaging_permission_missing` and `instagram_page_token_unavailable`.

### Changed

- Types that a wrapper may notice: `TyxterClientOptions.apiKey` is
  `string | undefined`, `ConstructorParameters<typeof Tyxter>[0]` includes
  `undefined` because `new Tyxter()` needs no argument, and the `HttpClient`
  constructor takes either an `apiKey` or a stored sign-in.

### Fixed

- `verifyWebhookSignature` returns `false` when `signature` is `undefined` or
  `null`. It threw a `TypeError`, so a JavaScript receiver that passed the
  header as it arrived failed on a request without a signature.

## [0.17.0] — 2026-12-21

### Added

- `MarketingUserActionWebhookEnvelope` and `MarketingUserActionWebhookData`
  for production `marketing.user_action` link clicks and landing-page views.
- `PlatformWebhookEnvelope` and `PlatformWebhookEventType` for the organization
  credit notifications a platform endpoint receives. Narrow the envelope by
  `type`; `source_event_id` is the same on every delivery of one event. New
  envelope and data types cover `credit.low_balance`,
  `credit.auto_topup_triggered`, `credit.auto_topup_failed` and
  `credit.hard_block_reminder`. They describe platform deliveries: a service
  endpoint keeps the fields it already received.
- `CreditRefundedWebhookEnvelope` and `CreditRefundedWebhookData` for
  `credit.refunded`. `kind` is `'cash'` for wallet credit and `'package'` for a
  message package, which never debits the wallet.
- `SalvyConnectionOperation` has two optional fields, `id` and `kind`
  (`'initial_validation'`, `'rotation'` or `'discovery'`), so a poll can match
  the operation it started. Receipts saved before these fields existed omit
  both.
- Beta: `DryRunVerdict` has two optional fields, `dry_run_reason`
  (`'sandbox_key'` or `'sandbox_connection'`) and `notice`, present only when
  the API ran a call as a dry run that did not ask for one. When a write is
  answered with a verdict that has a `dry_run_reason`, the SDK returns the
  verdict as before and, the first time on a client, prints one `console.warn`
  with the verdict's `operation` and `notice`. A dry run you asked for, by the
  header or by a `dry_run: true` body field, never warns. A missing or failing
  `console` does not change the result.

### Fixed

- When a proxy or CDN answers an API request with a page that is not JSON, such
  as an HTML 502, the SDK throws a `TyxterApiError` with the HTTP `status` and
  `code` `'non_json_response'`. It used to throw a bare `SyntaxError` without
  the status. The page does not say whether Tyxter processed the request, even
  when its status is 2xx: retry a write only with the same idempotency key.
  Thanks to @ghsaboias for the report
  ([tyxter-node#1](https://github.com/tyxter/tyxter-node/issues/1)) and
  @Beehtrix for the first fix
  ([tyxter-node#2](https://github.com/tyxter/tyxter-node/pull/2)).

## [0.16.0] — 2026-12-16

### Added

- Beta: client-level dry run. `new Tyxter({ apiKey, dryRun: true })` and
  `tyxter.withDryRun()` (a copy; the original client is unchanged) send the
  `Tyxter-Dry-Run: true` header on every `POST`, `PATCH`, `PUT` and `DELETE`;
  `GET` requests are unchanged. Tyxter runs the checks of the real call (for
  some operations only that the call would be accepted; each operation's API
  reference says what its dry run checks) and answers with the new
  `DryRunVerdict`. Nothing the real call would create, change or send is
  created, changed or sent; the request still counts against your rate limits
  and is recorded as a use of your API key. Such a client types the verdict
  as the result of every write method. A write that does not support a dry run throws a `TyxterApiError`
  with code `dry_run_unsupported` and is not carried out. `Tyxter` takes a type
  parameter, `Tyxter<true>` for a dry-run client; `Tyxter` alone is the client
  without `dryRun`, as before. A non-boolean `dryRun` throws a `TypeError`.
  A dry run answered with success but without a verdict (an API that predates
  the header) throws the new `DryRunNotHonoredError`, whose `body` holds the
  API's answer; the write may have been performed.
- Beta: `messages.create(input, { dryRun: true })`, the `messages.send*` helpers
  and the `whatsapp.send*` and `instagram.send*` helpers dry-run one send: they
  send the `Tyxter-Dry-Run: true` header with the input unchanged and return a
  `DryRunVerdict`, or throw the `TyxterApiError` the send would get. The SDK
  exports `DryRunMessageOptions`. Calls without `dryRun`, or with
  `dryRun: false`, send the same request as before; a non-boolean `dryRun`
  throws a `TypeError` before any request.
- `client.useCases.retrieveChecklist(useCase)` reads what the account still
  needs before a use case can run, including during credit exhaustion. Its typed
  `UseCaseChecklistResponse` gives each condition a status, a sentence for the
  person and, where something is missing, a dashboard link for the person or
  a docs link for the agent. The marketing campaign
  (`send-a-marketing-campaign-from-your-app`) is the only use case with a
  checklist.
- `billing.payPlanInvoice(body, idempotencyKey)` pays an open card-plan invoice.
  The SDK exports `PayPlanInvoiceRequest` and `PlanInvoicePaymentResponse`.
- `billing.currentPlan()` returns `open_invoice` for a past-due plan with a recorded open invoice
  and `null` otherwise. The field is optional on subscribe, change, and cancel results
  because an idempotent replay can return a response stored before it existed.
- `client.feedback.reply` posts a keyed follow-up and returns the detail of
  the report holding the reply. A reply to a report that is still resolved or
  dismissed at least 14 × 24 hours after its latest close returns a new report
  with `follows_up` pointing to the original.
- `client.feedback.get` returns `thread`. Feedback reads now type the
  `waiting_on_customer` status, report type, follow-up links and dismissal metadata.
- `client.feedback.create` accepts an optional `type`. The exported
  `FeedbackReportType` covers `question`, `bug`, `request`, and `feature_request`.
- `InboundMessageMutationWebhookEnvelope` types the opt-in `message.edited` and
  `message.revoked` events for original inbound WhatsApp messages on Business-app numbers.
  To receive either event, include its name in `subscribed_events` when calling
  `client.webhookEndpoints.create` or `client.webhookEndpoints.update`. On update,
  the supplied list replaces the existing list, so include all events the endpoint should receive.

### Removed

- The plan catalog drops `PlanOfferingResponse.annual_pix_fee_brl`. Use
  `monthly_fee_brl` for the monthly subscription price.
- Plan subscriptions now use a saved card. Omit `rail` or pass `stripe_card`.
  `SubscriptionBillingRail` no longer includes `pix_annual`. The checkout response
  drops `SubscribePlanResponse.pix` and the SDK drops `SubscribePixCheckout`.

## [0.15.0] — 2026-12-05

### Added

- Beta WhatsApp user-ID text and media replies inside the receiving number’s 24-hour service window. Pass `{ type: 'whatsapp_user_id', id }` as `to` in the WhatsApp text and media builders. Message reads expose that recipient. Tyxter checks consent at acceptance and again before sending. Reactions do not clear an opt-out keyword. An opted-out phone the sender used with the user ID blocks replies from every number in the environment.

- `sandbox.inboundMessages.create` accepts a WhatsApp `whatsapp_user_id` and
  optional `username`, with or without a sender phone. Omit `from` to rehearse
  a sender whose ID is an empty string on message reads and webhooks. Reactions
  still require a phone and accept neither identity field.

- `InteractiveMessagePayload` gains the `carousel` arm, exported as
  `InteractiveCarouselMessagePayload` (with `InteractiveCarouselCard` and
  `InteractiveCarouselQuickReplyButton`): 2 to 10 image or video cards in one
  WhatsApp message, sent with `whatsapp.sendInteractive` or
  `WhatsAppMessage.interactive`. It needs an open 24-hour customer-service
  window.
- Message reads and newly rendered message webhooks, including
  `group.message_received`, expose nullable `whatsapp_user_id` and `username`
  for inbound WhatsApp senders. A phone-less sender can also carry its
  attributed `profile_name`.

## [0.14.0] — 2026-12-03

This release removes methods, renames a phone field and changes how broadcasts
from Business-app numbers are admitted, so check the entries marked **Breaking**
before upgrading.

- `InboundSharedLocation` and `InboundSharedContact`: an inbound shared location
  or contact cards keep `type: 'unknown'`, and the content is now typed beside
  `unknown` as `location` (`latitude`, `longitude`, `name`, `address`, `url`) and
  `contacts` (names and phones), on message reads and on `message.received`.
  Both read `null` once the message is redacted.

- `MessageResponse.status_reason` documents a second value,
  `awaiting_earlier_message`: a queued message waits while an earlier message to
  the same recipient from the same sending number is not yet accepted by
  WhatsApp, for at most 30 seconds. The field stays typed as `string`; treat its
  values as open.

- `client.phoneNumbers.disconnectFromMeta(id, { idempotencyKey })` calls
  `POST /v1/phone-numbers/{phone_number_id}/disconnect-from-meta` and returns the
  disconnected connection, the same shape as `client.providerConnections.delete()`.
  It applies when the number is the only number its environment's Meta WhatsApp
  connection serves. The phone line is untouched. It throws a `TyxterApiError`
  with code `phone_number_meta_connection_shared` or
  `phone_number_not_linked_to_meta` (HTTP 409) otherwise.

- `client.phoneNumbers.cancelRenewal(id, { idempotencyKey })` cancels the renewal
  of a production line rented from Tyxter and returns `{ phone_number_id,
release_date }`. The line keeps serving until its release on the last UTC day
  of the month. It stops counting toward the phone-number limits at once, so a
  replacement can be ordered the same day. Phone reads add nullable
  `renewal_release_date`. A request after 12:00 UTC on the last day gets 409
  `phone_number_renewal_cancel_window_closed`, whose `error.details.reopens_at`
  says when to retry. An active, verifying or disconnected rented line can be
  cancelled; any other line gets 409 `phone_number_renewal_not_cancellable`.
- `client.webhookEvents.listen()`: one long poll (`wait_ms` above 0) is open per
  environment at a time. Another gets 409 `webhook_listen_already_active`, and a
  `wait_ms: 0` poll is never refused.
- `MetaDiagnosticsResponse` check codes add `health_limited`, a warning: Meta
  reports the entity can send only with limits and lists no errors for it.

- `InboundMessageMediaDescriptor` adds `caption?: string | null`: the text the
  sender wrote with an inbound image, video or document, on `message.received`
  and on message reads. It is `null` when there is none or once the message is
  redacted, and omitted for audio and stickers.

- `client.providerConnections.list()` and `client.providerConnections.retrieve()`
  now retain connections Meta removes after this feature becomes available. They
  show `disconnected` until you reconnect or delete them. Earlier removals stay
  hidden. Check each connection's `status` before use. The reads add
  `disconnection_reason` and `disconnection_initiated_by`. Both are null when Meta
  sends no cause object. If Meta sends one, each missing, malformed or unrecognized
  value reads as `unknown`.
  Phone list and retrieve add nullable `business_app_last_activity_at` for the latest
  stored provider timestamp from a recorded app message or a sync callback on the
  number's current connection. Tyxter records contact and history sync callbacks on
  a coexistence-enabled number's current connection even after the initial sync
  receipt closes, and a sync without a usable provider timestamp counts at arrival
  for the inactivity warning. The eligible phone-health sweep catches up retained
  app messages, including those recorded before this check was introduced, before
  deciding whether to warn.

- `client.phoneNumbers.list()` and `client.phoneNumbers.retrieve()` include
  `coexistence`, which is true for a number with recorded Meta confirmation.

- `MetaOnboardingConfigResponse` gains
  `login_options.extras.featureType: 'whatsapp_business_app_onboarding'`.
  Pass the full `login_options` from `client.providerConnections.meta.onboarding()`
  to `FB.login` to make the Business-app option available on your own signup page.

- **Breaking:** `client.batches.create()` accepts broadcasts from otherwise eligible
  WhatsApp senders, including Business-app numbers. When Tyxter has recorded Meta
  confirmation that the number uses both the app and Cloud API, broadcast and individual
  sends share a cap of 20 admissions per rolling second, checked immediately before
  each request. For a number with recorded Meta confirmation of coexistence, Tyxter
  releases groups of up to 10 recipients about every two seconds across that number's
  broadcasts, so `enqueued_count` rises gradually. With a healthy queue and no other
  work waiting on the number, allow about 34 minutes to release 10,000 recipients.
  Queue delays or other broadcasts can extend the wait. The API no longer returns
  `coexistence_broadcast_unsupported`, which organizations in the coexistence pilot
  could receive before this release. Earlier failed batches still return their stored
  `error_message` on reads.

- Salvy account registration and phone import accept the deprecated
  `continuation_terms_version` field as optional. The API ignores its value.

- **Breaking:** phone responses replace `salvy_management` with required-nullable `salvy_import`.
  For a live Salvy import it contains `provider_connection_id` and `provider_number_id`.
  The exported type is `SalvyPhoneImportResponse`.

- **Breaking:** removed `billing.phoneManagement.list()` and `billing.listPhoneManagement()`,
  along with `ListPhoneManagementQuery`, `ListPhoneManagementResponse`,
  `PhoneManagementCoverageResponse`, `PhoneManagementResponse`, and
  `PhoneManagementSummary`. The updated API responds with `404 route_not_found`
  to older SDKs that call the retired route.

- `MessageEchoWebhookEnvelope` types opt-in WhatsApp Business app echo snapshots
  with `message_id` equal to `id` and `echo.action` set to `created`, `edited`, or
  `revoked`.

- `client.sandbox.messageEchoes.create()` simulates WhatsApp Business app text echoes,
  edits, and revokes with a sandbox key.

- Message list, retrieve, and new cancel responses include `origin`. Its value
  is `api` for outbound sends through Tyxter, `whatsapp_business_app` for
  WhatsApp Business app echoes, and `null` for inbound messages. Older API
  responses and stored cancel replays can omit it.
- If Meta withheld an app echo recipient's phone, message reads return
  `{ type: "phone_e164", id: "" }` as the unresolved recipient. Treat the empty
  ID as unresolved.

- `ProviderConnectionOperationKind` gains `meta_partner_install_recovery`: Tyxter
  connecting a WhatsApp Business Account that Meta shared during a signup whose
  browser never returned. No request of yours queues it; poll the connection as
  for any other operation. An additive union value.

- `providerConnections.salvy.refreshDiscovery` saves the account list and then
  checks for new WhatsApp verification codes on live imports. Fresh production
  requests without Salvy BYOK plan coverage return
  `403 salvy_byok_subscription_required`. A code read can fail the accepted
  operation after the list is stored.

- `providerConnections.salvy.listNumbers` returns top-level `discovered_at`
  with the saved read time for the page, or null before a list is stored.

- `providerConnections.salvy.listNumbers` now returns `linked` and
  `linked_project_id` on each item. The project ID is disclosed only within
  the caller's organization. `imported_phone_number_id` is populated for a live
  import of the listed resource through the current connection when all holders
  are within the caller's organization. If any holder is outside your organization,
  both IDs are null even when the line has a live import through this connection.

- Public API responses for `402 plan_phone_limit_reached`,
  `403 salvy_byok_subscription_required`, and `503 salvy_byok_unavailable` now
  carry the `error.feedback` pointer. Read it at `TyxterApiError.rawBody.feedback`.
  This API behavior change uses the existing SDK error handling.

## [0.13.0] — 2026-11-18

### Fixed

- Provider-connection methods percent-encode connection IDs once in request paths,
  preserving Salvy and Meta action suffixes and list query parameters.
- `verifyWebhookSignature` now returns `false` for a signature that contains a
  non-ASCII character and has the same character count as the digest. It used
  to throw a `RangeError`, so a crafted `Tyxter-Webhook-Signature` header could turn a
  webhook handler's rejection into an unhandled error.
- `media.upload` now throws a `TyxterApiError` when the upload PUT is refused
  with the standard error envelope, so callers can branch on `code`
  (`media_blob_too_large`, `media_blob_content_type_mismatch`,
  `media_blob_token_invalid`, `media_storage_not_configured`). It used to throw
  a plain `Error` that kept only the HTTP status. `TyxterApiError` extends
  `Error`, and a refusal without an envelope still throws the old
  `Media upload failed with HTTP <status>.` message. The Python SDK is not
  updated here.

### Added

- Optional `WebhookEventEnvelope.source_event_id` matches the same source's listen
  `payload.id` across endpoints and retries. Historical snapshots and endpoint probes
  omit it; existing `id` remains the delivery identity.

- `InteractiveMessagePayload` gains the `cta_url` link-button arm, exported as
  `InteractiveCtaUrlMessagePayload`: send it with `whatsapp.sendInteractive`
  or `WhatsAppMessage.interactive`. It needs an open 24-hour customer-service
  window, like every free-form WhatsApp message.
- Phone list/retrieve type optional nullable `meta_connection_link` with
  `PhoneNumberMetaConnectionLinkResponse`. Live states are `linked`, `unlinked`,
  `connected_elsewhere` and `none`; display candidates share connection-side
  Meta-id and BYON/Salvy admission. Writes and stored replays omit it.

- Message reads and batch failure exports expose nullable `error_doc_url` for
  registered failures and retained guard reasons.

- Optional `error.doc_url` on error wire types and `TyxterApiError.docUrl` expose
  the server-supplied documentation link on recipient and sender marketing guard
  refusals. Older responses leave the view undefined.

- `MetaPhoneNumberAlreadyConnectedDetails` and optional
  `TyxterApiError.connectedPhoneHolder` expose the three same-organization holder
  ids on `meta_phone_number_already_connected` when supplied. Cross-organization
  and promoting-write race refusals omit details; async operation failures remain
  code-only. The Python SDK is not updated here.

- `ProviderConnectionResponse.phone_number_link` and `ProviderConnectionPhoneNumberLink`
  expose current same-organization phone linkage on connection list/retrieve reads:
  linked, connected_elsewhere, unlinked, rented_elsewhere or missing, with the relevant
  nullable ids. Writes/admission receipts and replays omit it; older APIs may omit it.
  The Python SDK is released separately and is not updated here.

- `PhoneNumberMetaSendHealthResponse` and the required-nullable
  `PhoneNumberResponse.meta_send_health` field expose Meta's observed send-health
  evidence, including its provider explanation and observation time.
- `phoneNumbers.retrieveRentalContract(id)` reads the phone's rental approval record
  and today's terms, including during credit exhaustion. Its typed
  `PhoneRentalContractResponse` distinguishes recorded, unrecorded and not-applicable rentals.

### Deprecated

- `webhookEvents.createListenSession()`, `webhookEvents.disableListenSession()` and the
  `listen_session_id` field of `ListenWebhookEventsQuery` and
  `RetrieveListenWebhookEventQuery`. Production `webhookEvents.listen()` and
  `webhookEvents.retrieveListenEvent()` no longer need a session: poll without one and send
  `next_cursor` back as `cursor`, which continues across sessions or with none. A production
  poll with no cursor, no session and no `start_at` now starts at the current tail; pass
  `start_at: 'oldest'` to replay the retained window (about 30 days). The methods and the
  field keep working; a session a production key passes is still validated, and sandbox keys
  ignore it. No removal date is set.

## [0.12.0] — 2026-11-06

### Removed (breaking)

- Removed `providerConnections.meta.register()`, `providerConnections.registerMeta()`
  and `providerConnections.rotateToken()`, their `RegisterMetaConnectionRequest` and
  `RotateProviderConnectionTokenRequest` types, and
  `MetaOnboardingConfigResponse.manual_credentials_endpoint`. Connect a new Meta
  account through Embedded Signup (`POST /v1/provider-connections/meta/oauth`,
  `providerConnections.meta.exchangeOAuth()` / `exchangeMetaOAuthCode()`) or a hosted
  `metaSignupSessions` session, and replace an existing connection's credential by
  sending a fresh Embedded Signup code to `exchangeOAuth()`.

### Added

- `phoneNumbers.requestMetaDiagnostics(id, input, { idempotencyKey })` and
  `getMetaDiagnostics(id)`, with the `CreateMetaDiagnosticsCheckRequest`,
  `MetaDiagnosticsSandboxScenario` and `MetaDiagnosticsResponse` types. Request a
  check, then poll the stored worker answer. Both REST routes require
  `phone_numbers:read` and answer during credit exhaustion. Answers include
  `check_accepted`, `checked_trace_id` and the `connection_unavailable` capability
  reason. Suspension checks distinguish policy suspension, re-onboarding and
  unrecognized account markers. The sandbox offers 37 diagnostic scenarios, including
  `meta_send_refused` and `message_quality_medium`.
- Diagnostics answers include live `display_name` and `account_review` checks.
  Unapproved display-name statuses `PENDING_REVIEW`, `DECLINED`, `EXPIRED`, `NONE` and
  `NON_EXISTS` are warnings and change no capability. Meta has returned `NON_EXISTS` in
  production; it shares `display_name_missing` with `NONE`. Account review `PENDING`
  and `DEFERRED` are warnings that leave `can_send` unchanged; Tyxter does not block
  sends for them. `REJECTED` is a blocker that makes diagnostics `can_send: false` with
  reason `meta_send_blocked`; Tyxter's send path is unchanged. Sandbox scenarios force
  these check codes; the missing-name scenario uses `NONE`. An answer stored by an
  earlier check may lack these checks until a new check completes.
- Diagnostics answer `can_use_flows: false` with reason `medium_message_quality` for
  numbers with Meta quality rating YELLOW (medium), following Meta's high-quality
  prerequisite for Flows. The `message_quality` check stays a warning and raises no
  feedback pointer. Flows and send routes are unchanged. The `message_quality_medium`
  sandbox scenario forces this result. An answer stored by an earlier check can still
  show `true` until a new check completes.
- Diagnostics answers expose Meta's Official Business Account request state in
  `phone.facts.official_business_account` when Meta returns an object. Group
  capability uses `oba_status` first and the undocumented `is_official_business_account`
  boolean as a fallback; unresolved OBA lists `phone.official_business_account.oba_status`
  in `can_create_groups.missing`. An answer stored by an earlier check may omit the
  object and list `phone.is_official_business_account` as missing until a new check
  completes; both missing-fact values are accepted. The boolean fact remains available,
  and the sandbox non-OBA refusal is unchanged.
- WhatsApp Business group messages: `whatsapp_group` on `MessageIdentity` and on the
  WhatsApp `recipient` (`WhatsAppRecipientIdentity`, with the exported
  `WhatsAppGroupRecipientIdentity` type), so `messages.create()` can send to an active
  group from the phone number that hosts it. Participant replies arrive as
  `group.message_received`, typed by `GroupMessageReceivedWebhookData` and
  `GroupMessageReceivedWebhookEnvelope`. `sandbox.inboundMessages.create()` accepts an
  optional `group_id` to simulate a participant reply in that group.
- Optional `idempotencyKey` on ten methods whose routes now accept `Idempotency-Key`:
  `aiAgents.update()`, `apiKeys.rename()`, `automations.update()`,
  `automations.cancelRun()`, `llm.updateRoute()`, `messages.requestTranscription()`,
  `messages.typing()` (`TypingIndicatorOptions`), `sandbox.templates.setStatus()`,
  `templates.estimateCost()` and `webhookEvents.createListenSession()`. Existing calls
  are unchanged. A keyed `requestTranscription()` response, and its replay, carries
  `text: null`; `retrieveTranscription()` returns the text.
- `CreditBalanceExhaustedDetails` on `TyxterWireErrorBody.details`: a
  `402 credit_balance_exhausted` error carries `top_up_url` (the organization's billing
  page) and `reachable_routes` (the `method` and `path` of each public route that still
  answers while credit is exhausted) in `TyxterApiError.rawBody.details`. Status, code
  and message are unchanged; the legacy `details` and `body` views keep their shape.
- Optional `animated` on `InboundMessageMediaDescriptor` (`media` from
  `messages.retrieve()` and `content.media` on `GroupMessageReceivedWebhookData`): for a
  `sticker`, `true` when animated and `false` when static. It is omitted for other kinds
  and when Meta sent no signal.
- `'syncing'` on `ProjectProfileMetaSyncResponse.status` (`profile.meta_sync` on
  project responses): a requested WhatsApp profile sync is queued or running in a
  Tyxter worker, and the other fields keep the last result.
- Optional `held_event_count` and nullable `oldest_held_event_at` on webhook endpoint
  create, list, get, update, signing-secret rotation and delete responses. They report
  the number of pending events currently held and the oldest held event's creation
  time; current reads emit `0` and `null` when none are held.
- `ServiceWindowRequiredDetails` and `TyxterApiError.serviceWindow` for typed
  `service_window_required` evidence when supplied by the server: `reason`
  (`no_inbound`, `window_expired`, or `recipient_ambiguous`) and nullable
  `last_inbound_at`. The complete response stays in `rawBody`; legacy error views
  retain their shape.
- Optional nullable `operation` on `ProviderConnectionResponse` (`kind`, `state`,
  `error_code`, `updated_at`), with the `ProviderConnectionOperation`,
  `ProviderConnectionOperationKind` and `ProviderConnectionOperationErrorCode`
  types. It reports the worker operation behind an asynchronous connect; poll
  `providerConnections.retrieve()` until `state` is `succeeded` or `failed`.
  `ProviderConnectionOperationKind` is `meta_oauth_exchange` (queued by
  `exchangeMetaOAuthCode()`, including a hosted Embedded Signup completion),
  `meta_registration_completion` (queued by `completeMetaRegistration()`, also
  `meta.completeRegistration()`), `iniciador_agentic_registration` (an Iniciador
  agentic payments registration made in the dashboard, reported by `list()` and
  `retrieve()`), `meta_registration` (a Meta registration made internally) or
  `meta_token_rotation` (legacy queued rotations only). On `failed`, `error_code` is a
  `ProviderConnectionOperationErrorCode`: the stable code the same route answered
  synchronously before its provider call moved to a worker, such as
  `whatsapp_credentials_invalid`, `meta_oauth_exchange_failed`,
  `meta_payment_method_required` or `agentic_provider_unavailable`.

### Changed

- Release WhatsApp Business groups without the beta designation in SDK type
  documentation. Eligibility, limits and API contracts are unchanged.
- From the next groups eligibility check, Meta's documented Official Business Account status
  (`official_business_account.oba_status`) decides the OBA fact before the undocumented
  `is_official_business_account` boolean. `APPROVED` counts as OBA; `NOT_STARTED`, `PENDING`
  and `REJECTED` answer `not_eligible` with `not_official_business_account`. For otherwise
  usable numbers, new `POST /v1/groups` requests then refuse with
  `group_phone_number_not_eligible` where a missing boolean previously yielded `unknown`
  and admitted creation when the other eligibility facts passed. A status that conflicts
  with the boolean follows the status. The response shape and reasons are unchanged.
- `providerConnections.exchangeMetaOAuthCode()`
  (`POST /v1/provider-connections/meta/oauth`) now resolves with `202` and the
  connection carrying a queued `operation` of kind `meta_oauth_exchange`, instead of
  a `201` with a `connected` connection. Tyxter sends the single-use code to Meta
  at most once, never twice, and completes Embedded Signup after the response; poll
  `providerConnections.retrieve(id)` until `operation.state` is `succeeded` or
  `failed`. Code-exchange and Embedded Signup refusals (`meta_oauth_exchange_failed`,
  `meta_waba_missing`, `meta_payment_method_required`, `meta_identity_enforced` and
  the other onboarding codes) no longer reject the promise: they arrive in
  `operation.error_code`. Refusals that need no Meta call (invalid body, sandbox
  key, missing app credentials, an ended signup run, policy suspension) still
  reject. The same code sent again while its exchange is queued resolves with
  that exchange's connection. Display-name `warnings` now come only for a
  `display_name` the request supplied, not for the WhatsApp Business Account name
  read from Meta.
- `providerConnections.completeMetaRegistration()`
  (`POST /v1/provider-connections/{id}/meta/complete-registration`, also
  `providerConnections.meta.completeRegistration()`) now resolves with `202` and
  the still-`pending` connection carrying a queued `operation` of kind
  `meta_registration_completion`, instead of a `200` with a `connected`
  connection. Tyxter re-runs the remaining signup steps from the stored
  credentials after the response; poll `providerConnections.retrieve(id)` until
  `operation.state` is `succeeded` or `failed`. Onboarding and credential refusals
  (`meta_waba_missing`, `meta_payment_method_required`,
  `meta_phone_number_already_connected`, `meta_identity_enforced` and the other
  onboarding codes) no longer reject the promise: they arrive in
  `operation.error_code`, and the connection stays `pending`. Refusals that need
  no Meta call (an already connected connection, no stored credential, sandbox
  key, policy suspension, missing app credentials) still reject. A second call
  while a completion is queued resolves with that queued one. The response
  carries display-name `warnings` for a name the customer chose, and none for a
  placeholder name that the worker replaces with the WhatsApp Business Account
  name.
- `metaSignupSessions.retrieve()` (`GET /v1/meta-signup-sessions/{session_id}`)
  can report `processing` for up to about 16 minutes past `expires_at`, instead
  of about 10: a hosted completion claimed before `expires_at` now finishes in a
  Tyxter worker, bounded by that worker's fifteen-minute limit. The shape is
  unchanged.
- `metaSignupSessions.create()` now answers `meta_signup_session_pending` ahead of
  `meta_signup_connection_exists` when both apply. A pending connection with no
  credential and no queued operation no longer blocks create.

## [0.11.1] — 2026-10-16

- Release through the public repository's npm Trusted Publisher after the initial
  package bootstrap. The SDK API is unchanged from 0.11.0.
- Document npm's two-day deadline for activating a new publishing connection.

## [0.11.0] — 2026-10-16

- Publish the SDK as `tyxter` from `tyxter/tyxter-node`. Replace
  `@tyxter/sdk-js` imports with `tyxter`, including `/webhook-verifier`.
  The package rename preserves the existing API and signature scheme.
- Keep existing scoped package versions installable; publish future releases
  under `tyxter`. Public repository CI checks contributions and release packages.

### Added

- Optional nullable `current_month_payment_status`, `service_state` and `disable_at`
  on `billing.phoneManagement.list()` rows, plus `summary.next_charge_brl` for the
  exact total due at `summary.next_charge_at`. Existing coverage fields retain their
  meanings; charged `prepaid` coverage alone does not prove payment.
- Nullable `rejection_code` and `rejection_details` on `FlowResponse`, typed by the
  exported `FlowRejectionCode` (`meta_account_integrity`, `meta_validation_errors`,
  `meta_permission_denied`, `provider_rejected`, `provider_not_configured`) and
  `FlowRejectionDetails` (provider code and subcode, `diagnostics_status`,
  `account_health` and `validation_errors`). Branch on the stable code; never parse the
  unchanged `rejection_reason`. Historical records have null diagnostics.
- Optional `channels.agentic_payments.platform_default` on `providerConnections.status()`
  (`configured`, `active`, `kyc`): managed app configuration, stored-row ownership and
  production KYC eligibility. A disconnected slot can recover on first agentic use;
  availability alone is not connected readiness.

### Fixed

- `phoneNumbers.list()` / `retrieve()` and every phone response: `salvy_management.state`,
  `coverage`, `covered_until`, `next_charge_at`, `next_charge_brl` and `suspension_reason`
  now report billing's live read of the number, the same values as
  `billing.phoneManagement.list()`. They used to keep the values written at import, so a
  number disabled for non-payment still read `enabled` with `plan` coverage. The shape is
  unchanged; `suspension_reason` now carries `disabled_unpaid_month_end`,
  `funding_required` or `not_serving`.

## [0.10.0] — 2026-10-14

### Added

- Phone number rental orders: `phoneNumbers.createOrder(input, { idempotencyKey })`
  (`POST /v1/phone-numbers/orders`, scope `phone_numbers:write`) and
  `phoneNumbers.retrieveOrder(orderId)` (`GET /v1/phone-numbers/orders/{order_id}`, scope
  `phone_numbers:read`), with the `CreatePhoneNumberOrderRequest` and
  `PhoneNumberOrderResponse` types. A production order's `preview` carries the activation
  amount and month, then each later charge's month (`period_start`, `period_end`), earliest
  charge instant (`charged_from`) and `amount_brl`. In production an order waits for an owner
  or admin to approve it through its `approval_url`, and nothing is rented or charged before
  then. In sandbox an order is approved when it is created and provisions a simulated number. A replay
  of the same idempotency key returns the order as it was created; read the order for its
  current status.
- Readonly `TyxterApiError.rentalOrder` and the exported
  `PhoneNumberRentalApprovalRequiredDetails` type. On a
  `409 phone_number_rental_approval_required` error, `rentalOrder` holds the order from
  `error.details.order`: its `id`, the `approval_url` to hand to an organization owner or
  admin, and its `expires_at`. It is `undefined` on every other error, and
  `TyxterApiError.details` is unchanged.

### Changed

- `renewal` on `phoneNumbers.list` and `phoneNumbers.retrieve` now reports renewal policy v2
  facts for the number's current UTC month, in the same `PhoneRenewalSummary` shape:
  - `state: 'upcoming'` means the month is paid, or the number was not charged for it;
    `at_risk` means this month's rental charges left the organization's balance below zero,
    this number was charged for the month, and the balance has not come back to zero or
    above.
  - `next_renewal_at` is the monthly charge at 00:05 UTC on the 1st; it stays on this month's
    1st until this month's charge for the number is recorded, from November 2026, the first
    month charged on its 1st.
  - `release_cutoff_at` is when a free-plan number is released if the month is still unpaid.
  - `automatic_release_enabled` is `true` on the free plan and `false` while a paid plan keeps
    the numbers.
  - `amount_brl` is this month's rental charge for the number, with four decimals, or `null`.
  - The retired fields `cycle_id`, `renewal_warning_48h_at`, `renewal_warning_24h_at`,
    `grace_selected_at`, `grace_ends_at`, `release_requested_at` and
    `provider_evidence_observed_at` are always `null`.
  - Renewal history from `billing.phoneRenewals` reports `renewal_warning_48h_at` and
    `renewal_warning_24h_at` as `null`.

- Automatic top-up `enabled`, read by `billing.autoTopup.retrieve()`, now changes without a
  write of yours: a failed automatic top-up turns it `false`. `billing.paymentMethods.save` and
  `billing.paymentMethods.setDefault` turn back on only a configuration a failure turned off,
  pointed at that card; `billing.autoTopup.update` with `enabled: true` turns it on as well.
  None of these charges immediately.

### Deprecated

- `billing.phoneRenewals` (`list`, `retrieve`), `billing.listPhoneRenewals` and
  `billing.retrievePhoneRenewal` (`GET /v1/billing/phone-renewals` and
  `GET /v1/billing/phone-renewals/{cycle_id}`). They keep returning the renewal cycles recorded
  by the retired prepaid design; no new cycle is recorded. Read the `renewal` field on phone
  numbers instead. No removal date is set.

### Fixed

- `phoneNumbers.retrieve`, `disconnect`, `release`, `transfer`, `convertToByon` and
  `completeSalvyRegistration` URL-encode the phone id as one path segment, as
  `retrieveOrder` already did. Tyxter phone ids contain no reserved characters, so requests
  for real ids are unchanged; an id containing `/`, `?` or `#` no longer reaches a different
  route.

## [0.9.0] — 2026-10-06

### Fixed

- Subscription subscribe/change send the flat API request body. Subscribe/change/cancel
  send the supplied idempotency key in the header, preserving existing call signatures.
- Package purchases are card-only; `payment_method` is optional and the SDK accepts the
  optional `payment_method_id` saved-card selector.
- Phone-specific LLM routes can be read with `llm.getRoute({ phone_number_id })` and deleted
  with `llm.deleteRoute({ idempotencyKey }, { phone_number_id })`. Existing default-route
  calls remain supported.
- `contacts.list` exposes `search`, `status`, and `tag_id`; automation updates allow
  `description: null`. Consent, AI/LLM, flow, payment-method, auto-top-up, retention, and
  template-cost inputs expose their exact API fields instead of untyped JSON.
- Optional trace headers are available on device authorization create/token, batch
  reads/controls, media reads/delete, and transcription retrieval.
- Compile-time request parity and schema-validated request tests cover these corrections.
- Clarify that remaining messaging allowance uses the configured safety margin
  and sending-phone quality ratio. Linked phones share portfolio usage but can
  report different estimates when quality differs. This quality-aware change adds
  no fields to public phone reads; additional dashboard pacing fields remain BFF-only.

### Deprecated

- `whatsappChannels`, `WhatsAppChannelsResource`, and `WhatsAppChannelMessage` are legacy
  unsupported helpers. The public API rejects their payloads with `invalid_message_request`.
  They remain available to preserve imports and existing error handling; they do not publish
  to WhatsApp Channels. The SDK examples now show only supported message channels.

### Added

- Beta WhatsApp Business groups eligibility read: `groups.retrieveEligibility`
  (`GET /v1/groups/eligibility`, scope `groups:read`) and the `GroupEligibilityResponse` type.
  It answers from Tyxter without reaching Meta. WhatsApp Business groups are business-owned groups
  created through Meta's Groups API, never personal WhatsApp groups.

- Beta WhatsApp Business groups eligibility check: `groups.createEligibilityCheck`
  (`POST /v1/groups/eligibility-checks`, scope `groups:write`, optional `idempotencyKey`). It
  returns 202 with the stored answer and a new `check_requested_at`; a Tyxter worker reads the
  facts from Meta afterwards, and `groups.retrieveEligibility` shows the result.

- Beta WhatsApp Business group create: `groups.create` (`POST /v1/groups`, scope `groups:write`,
  optional `idempotencyKey`) and the `GroupResponse` type. It returns 202 with the group as
  `pending`; a new group stays `pending` until a Tyxter worker resolves its create outcome, and a
  create the worker finds it cannot send (for example the number was released meanwhile) ends `failed`
  with a `failure.code` saying why.

- Beta WhatsApp Business group list: `groups.list` (`GET /v1/groups`, scope `groups:read`) with
  cursor pagination and optional `phone_number_id` and `status` filters, and the
  `ListGroupsResponse` type.

- Beta WhatsApp Business group webhook types: `GroupWebhookData` / `GroupWebhookEnvelope` for
  `group.created`, `group.create_failed`, `group.deleted`, `group.delete_failed`,
  `group.invite_link_reset` and `group.invite_link_reset_failed`, and
  `GroupParticipantWebhookData` / `GroupParticipantWebhookEnvelope` for
  `group.participant_joined` and `group.participant_removed` (`initiated_by` on a removal only).

- Beta WhatsApp Business group retrieve: `groups.retrieve` (`GET /v1/groups/:group_id`, scope
  `groups:read`). The id is percent-encoded into the path, so a personal WhatsApp group invite
  link or app group id returns `422 personal_whatsapp_group_not_supported`; any other unknown id
  returns `404 group_not_found`.

- Beta WhatsApp Business group delete: `groups.delete` (`DELETE /v1/groups/:group_id`, scope
  `groups:write`, optional `idempotencyKey`). It returns 202 with the group: an `active` group as
  `deleting` (a Tyxter worker then deletes it), a `failed` group as `deleted`, and a `deleting` or
  `deleted` group unchanged; a `pending` group returns `409 group_not_active`. It keeps working
  when the `groups` feature family is disabled.

- Beta WhatsApp Business group invite-link reset: `groups.resetInviteLink`
  (`POST /v1/groups/:group_id/invite-link/reset`, scope `groups:write`, optional `idempotencyKey`).
  It returns 202 with the group still `active`; while it stays `active`, a Tyxter worker then
  stores the new `invite_link`, or records `failure` and keeps the old link. While the group is
  `deleting`, the reset's outcome leaves `failure` to the delete, and in production a reset not yet
  sent when the delete is accepted is not sent (reset again if the delete is refused). Any other
  status returns `409 group_not_active`; a same-key retry never resets again. A new request
  while a reset worker is running returns `409 group_invite_link_reset_in_progress`; retry after
  it finishes. A queued reset can still be superseded before a worker starts it.

- Beta WhatsApp Business group participants: `GroupResponse` gains `participants` (each `wa_id`
  and `joined_at`) and `participant_count`, the current members Tyxter recorded from Meta's
  participant events (sandbox: the simulation below); a `deleted` group lists none.

- Beta sandbox participant simulation: `sandbox.groups.simulateParticipant`
  (`POST /v1/sandbox/groups/:group_id/participants`, scope `groups:write`, sandbox keys only,
  optional `idempotencyKey`). It simulates a participant joining (`join`) or leaving (`remove`) an
  `active` group and returns 200 with the group; a join of a current member or a removal of a
  non-member changes nothing, so a retry never records the fact twice. A ninth joined participant
  returns `409 group_participant_limit_reached`.

- `client.payments.cancel(id, { idempotencyKey })` queues merchant hosted-checkout cancellation and returns the current payment; a keyed replay returns the original receipt, so retrieve or poll for provider confirmation. Transparent Pix returns `payment_cancellation_unsupported` with feedback.

- `billing.balance()` returns `held_brl`, the credit held by outstanding production holds and
  already deducted from `balance_brl`. `billing.listLedger()` entries are now typed as
  `LedgerEntryResponse` (previously untyped JSON objects): `type` adds `hold` and `release` for
  payment completion fees, `source_type` adds `payment_fee_hold` (also accepted as a filter), and
  every entry has nullable `payment_fee` (`payment_object`, `payment_id`, `reservation_id`). Only
  `debit` entries are spend.

- `PaymentResponse` and `AgenticPaymentResponse` carry optional `fees` (type `PaymentFees`) on
  create, retrieve, list and every other route that returns a payment: `simulated` (sandbox),
  `rate_card_id` (pricing version), `initiation` (`reservation_id`, `amount_brl`, `charged_at`)
  and `completion` (`reservation_id`, `rate` as a fraction such as `"0.01"`, `amount_brl`, `state`
  `held` | `settled` | `released` | `unresolved`, and its timestamps). `null` means no fee is owed
  (the payment was charged none: accepted before payment-service fees applied, or by an API
  version that did not charge them). An `Idempotency-Key` replay (creation, request approval, the
  sandbox status route or cancel) returns its stored response, with `fees` as at the original
  call, so read the payment for the current state; the key is absent only on such a replay whose
  response was stored before the field existed.

- Message read senders and newly rendered `message.*` webhook data now include nullable
  `profile_name`, the captured customer WhatsApp profile name for resolved inbound WhatsApp
  messages. It is `null` for all other sender kinds and after privacy cleanup.

- Customer-owned Salvy BYOK provider-connection methods: `providerConnections.salvy.register`,
  `.rotate`, `.refreshDiscovery`, and `.listNumbers`. Writes require an idempotency key and
  return the existing asynchronous provider-connection receipt; number reads use the persisted
  cursor snapshot. The SDK now exports the matching Salvy request, operation, number, provider,
  channel, and setup-target types.

- Customer-owned Salvy phone foundation methods: `phoneNumbers.importSalvy` (`POST
/v1/phone-numbers/import-salvy`), `phoneNumbers.completeSalvyRegistration` (`POST
/v1/phone-numbers/:phone_number_id/salvy/complete-registration`),
  `phoneNumbers.convertToByon` (`POST /v1/phone-numbers/:phone_number_id/convert-to-byon`), and
  `billing.phoneManagement.list` (`GET /v1/billing/phone-management`). The three mutations require
  an `Idempotency-Key`; management list is read-only. While runtime admission is inactive, import
  returns `503 salvy_byok_unavailable` even for a plan whose `salvy_byok_enabled` flag is true.
  Integrating agents should use the provider-connection methods for cached discovery and must not
  infer enrollment readiness from that plan flag.

- Optional advisory `warnings` on phone provision/connect and Meta WhatsApp
  registration responses. Legacy responses may omit the field; phone read types
  retain their existing shape.

- Optional `prompt` and `keywords` on transcription create/retry requests, with
  normalized replay, retry inheritance and explicit empty clearing.

- Optional `TyxterErrorBody.retryable` and readonly `TyxterApiError.retryable`
  expose the `false` stop hint for `402 credit_balance_exhausted`. Stop automatic
  retries until credit recovery; legacy omission remains `undefined`. The SDK
  does not add retries or a recovery timer.

## [0.8.0] — 2026-09-01

The `sdk-js-v0.7.0` tag was never pushed, so the 0.7.0 section below never
reached npm — the registry stayed on 0.6.0. This release is the first published
artifact carrying both the 0.7.0 surface and the additions here.

### Added

- Optional `voice` on WhatsApp media payloads. Set `voice: true` for an
  OGG/Opus mono voice note; omit it or use `false` for ordinary audio. The
  field is intentionally unavailable on Instagram media payloads. Additive;
  no package version bump or publish accompanies this change.
- `MediaDownloadHint` plus `download` on media asset and consumed inbound-media
  response types. The `{ method: 'GET', path }` value points to the
  authenticated five-minute URL-minting route; it never contains the signed URL
  itself. Non-downloadable asset states report `download: null`, while failed,
  expired, and deleted inbound descriptors omit the affordance.
- `PhoneLessInboundSenderIdentity` and `MessageReadSenderIdentity` document the
  existing production inbound WhatsApp fallback where Meta withholds the
  customer phone and message reads return `sender: { type: 'phone_e164', id: '' }`.
  The empty id is output-only and unresolved; request and recipient identities
  remain non-empty.
- Typed `MessageMediaTranscriptionWebhookEnvelope` success/failure union and
  the additive `message.media_transcription_failed` terminal webhook contract.
  Failed transcript events expose the same stable `error_code` as the GET
  receipt and carry no speech or provider details.

## [0.7.0] — 2026-08-24

### Added

- `'tier_2k'` on `PhoneMessagingTier` — `messaging_tier` on phone-number
  responses and on the `phone_number.messaging_tier_changed` /
  `messaging_limit_paused` / `messaging_limit_resumed` webhook payloads. Meta now
  sets business-initiated messaging limits per business portfolio on a
  250 → 2K → 10K → 100K → unlimited ladder, and `TIER_2K` used to arrive as
  `'unknown'`. On a linked Meta phone this is descriptive portfolio health, not a
  second per-phone quota: the existing remaining-allowance field repeats the
  shared portfolio estimate. Additive with no SDK version bump: a reader that
  switches on the enum should keep its default branch.
- `retry_after_ms` on the error body, exposed as `TyxterApiError.retryAfterMs`.
  It is set on `429` rate-limit responses — the shared API limiter and the
  manual transcription-retry cooldown each name the wait they are enforcing —
  and is absent everywhere else, so schedule from it when it is present and
  fall back to your own backoff when it is not. Additive and optional: an
  older SDK ignores it.
- `discovery` on the error body, carrying `openapi` and `well_known`: the two
  constant relative paths on the API host that describe what the API actually
  serves. It is attached to `route_not_found` responses on `/v1/*` paths, so a
  caller that guessed a route can read the spec instead of guessing again.
  Both values are fixed constants and are never derived from a request header,
  so a spoofed `Host` cannot aim a 404 at someone else's origin. Read it
  through `err.body.discovery` — there is no dedicated accessor. Additive and
  optional: an older SDK ignores it.

- Two inbound `type` values on message retrieve/list responses: `unsupported`
  (the provider refused to deliver the content — WhatsApp video notes, polls,
  some view-once content) and `unknown` (the provider delivered a type Tyxter
  does not project yet, such as a shared location or contact card). Both used to
  arrive as a `text` message with no body. `type` remains an open string, so a
  reader that switches on it keeps working.
- `unsupported: InboundUnsupportedDescriptor | null` and
  `unknown: InboundUnknownDescriptor | null` on `MessageDetailResponse` and list
  rows, carrying the provider's own type name plus — for a refusal — its error
  code and explanation. Both are present without `include: 'payload'`, are
  mutually exclusive, and are `null` on every other message, so an integrator
  can tell a refused video note from an unmodelled location without parsing raw
  provider payloads.
- `sandbox.inboundMessages.create()` accepts `type: 'unsupported'` and
  `type: 'unknown'`, plus optional `unsupported` / `unknown` blocks whose
  `provider_type` overrides the default (`'video_note'` / `'location'`). A
  refusal's reason is synthesized as the real WhatsApp one — code `131051`,
  "Message type is currently not supported." — so a sandbox key produces the
  same message row, retrieve/list descriptor, and `message.received` content as
  the provider path and both branches are rehearsable before connecting Meta.
- `openai.stt` as a capability-specific provider credential setup target and
  `completed_stt_provider` on setup-session responses. STT completion is
  separate from TTS and generic provider connections, and never returns the
  plaintext key. Setup responses now expose the exact target/status state union
  in TypeScript and generated JSON Schema: non-completed sessions have all
  completion axes null, while a completed session populates only its matching
  axis. Sandbox creation rejects `openai.stt` with
  `provider_credential_setup_stt_sandbox_unsupported` because its deterministic
  transcription simulator needs no provider credential.
- `messages.retryTranscription(messageId, body, { idempotencyKey, traceId? })`
  for bounded manual recovery of a failed inbound-audio transcription. The
  `idempotencyKey` option is required; same-key retries replay the accepted
  receipt instead of opening another generation.
- Standalone marketing `COPY_CODE` template buttons through the existing
  free-form template component fields. The package README and public type
  comments now pin the authoring and send shapes, including the distinction
  from OTP `COPY_CODE`, the no-text rule, and the direct-send-only limitation.

### Changed

- Typing-indicator guidance now requires the Tyxter message ID at
  `message.received.data.message_id`; the webhook envelope ID and Meta provider
  ID cannot target `messages.typing()`.

## [0.6.0] — 2026-08-08

### Added

- Typed native WhatsApp `order_details` interactive messages with Brazil Pix
  `pix_dynamic_code` payment settings. Tyxter admits the free-form request only
  after its own prechecks, but Meta evaluates WABA and message eligibility at
  provider-send time, so an accepted response is not a delivery guarantee.
  Native Pix settlement remains the caller's merchant/PSP responsibility.
- `waba_ban_state`, `account_review_status`, and `restrictions` on full
  `ProviderConnectionResponse` objects, including provider lists and payment
  connection-status embeds. The raw Meta vocabularies remain forward-compatible
  strings; each restriction has `restriction_type`, nullable `expiration`, and
  nullable `remediation`.
- `InboundMessageMediaDescriptor` and nullable `media` on message retrieve/list
  responses. It matches the `message.received` webhook descriptor, so polling
  integrations can discover the Tyxter `mda_*` handle without parsing raw Meta
  payloads or matching against the media list.
- `media.createDownloadUrl(assetId)` and `MediaAssetDownloadResponse` for minting
  a fresh short-lived capability URL from an inbound attachment's Tyxter
  `mda_*` asset id.
- `messages.requestTranscription(messageId, request)` and
  `messages.retrieveTranscription(messageId)`, with
  `RequestMessageMediaTranscription` and `MessageMediaTranscriptResponse`, for
  opt-in asynchronous transcription of inbound WhatsApp audio.
- `media.list({ source })` filtering with the new `MediaAssetSource` type, plus
  `source`, `provider`, `provider_media_id`, `failure_code`, and
  `failure_message` on `MediaAssetResponse`. `MediaAssetStatus` now includes
  `failed` for terminal inbound-download failures.

### Changed

- `providerConnections.meta.exchangeOAuth()` accepts a code-only request when
  Meta's browser relay omits `waba_id`. Tyxter continues only when the OAuth
  token proves exactly one WhatsApp Business Account; otherwise it preserves a
  retryable setup and returns `meta_waba_missing`.
- `WebhookEventLogResponse.payload` is documented as `null` after contact
  erasure or retention clearing; the event-log row remains available.

## [0.5.0] — 2026-08-05

Additive WhatsApp messaging-limit visibility and typing-indicator support.
These surfaces let SDK consumers explain deferred sends, estimate when a phone
number or batch will regain capacity, and signal that a reply is being composed.

### Added

- `status_reason` on `MessageResponse` (inherited by `MessageDetailResponse` and
  list rows) — why a message is in its current status. Today the only value is
  `messaging_limit_pacing`: the send is being held because the sending number has
  used up WhatsApp's daily allowance of new recipients. Typed as `string | null`
  rather than a union, deliberately: more reasons may be named later.
- `pacing` on `MessageBatchResponse`, with the new `MessageBatchPacingResponse`
  type — an accept-time forecast of how many recipients will wait for allowance
  and how many daily windows the batch should span. `null` on retrieve and list.
- `remaining_messaging_allowance_estimate` on `PhoneNumberResponse` — how many
  new recipients the number can still start a conversation with. An estimate, and
  `null` means "cannot estimate", never zero.
- `messages.typing(messageId, { traceId })` and `TypingIndicatorResponse` for
  `POST /v1/messages/:message_id/typing`. The call marks the inbound WhatsApp
  message as read, shows the typing indicator, and forwards an optional trace ID;
  it intentionally accepts no idempotency key because it persists nothing.

### Fixed

- Updated the canonical sandbox webhook signature vector to include the
  deterministic sandbox provider message ID.

## [0.4.0] — 2026-08-03

Eighteen commits had changed `src/` since 0.3.1 without a release, so npm
consumers were installing types that under-described the product by two whole
resources. Verified against the published artifact: the 0.3.1 tarball contains
zero occurrences of `suspension_reason` and no `dist/resources/data-retention.js`
at all, while the docs site and module READMEs both instruct integrators to read
that field off a provider connection.

Minor rather than patch because these are new resources, not new fields.

### Added

- `dataRetention` resource — `get` and `update` against `/v1/data-retention`.
- `metaSignupSessions` resource — `create` and `retrieve` for the Meta embedded
  signup handoff.
- `suspension_reason` on `ProviderConnectionResponse`.
- Additive fields and options across `flows`, `llm`, `aiAgents`, and `sandbox`.

### Fixed

- Route and header coverage re-pinned to the launch manifest, closing the gap
  between shipped source and published types.

## [0.3.1] — 2026-07-21

### Changed

- Relicensed to **MIT**, with the `LICENSE` file shipping inside the tarball.

### Added

- `sandbox.llm.setFailure` for deterministic LLM failure scenarios.

## [0.3.0] — 2026-07-14

### Added

- Structured phone recipients: `to` accepts
  `{ countryCallingCode, nationalNumber }` alongside the existing
  `to: "+E.164"` string form, which remains supported.

### Fixed

- Payment and phone contract gaps surfaced by the conformance walk.

## [0.2.0] — 2026-07-10

### Added

- Opt-in `include=payload` on `messages.list`, returning stored request payload
  and metadata (both `null` without it).

### Fixed

- Webhook and LLM contract regressions; signing-secret fixture alignment.

## [0.1.0] — 2026-07-08

First published release.

### Added

- `Tyxter` client with API-key auth, base-URL override, and idempotency support.
- Core resources: messages, media, templates, contacts, batches, audiences,
  phone numbers, provider connections, api-keys, webhook-endpoints,
  webhook-events, sandbox, usage, billing, payments, agentic payments,
  AI agents, automations, flows, LLM routes, rate cards, fiscal, and feedback.
- Channel-native helpers for `whatsapp`, `instagram`, and `whatsappChannels`.
- Customer-side webhook signature verifier, so integrators do not re-implement
  the HMAC check.
