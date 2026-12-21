import type { WebhookEventEnvelope } from './contracts.js';

export interface CreditHardBlockLiftedWebhookData {
  organization_id: string;
  balance_brl: string;
  floor_brl: string;
  top_up_url: string;
}
export interface CreditHardBlockEngagedWebhookData extends CreditHardBlockLiftedWebhookData {
  trigger: 'usage' | 'phone_renewal' | 'reversal' | 'reconciliation';
}
export type CreditHardBlockEngagedWebhookEnvelope = WebhookEventEnvelope<
  'credit.hard_block_engaged',
  CreditHardBlockEngagedWebhookData
>;
export type CreditHardBlockLiftedWebhookEnvelope = WebhookEventEnvelope<
  'credit.hard_block_lifted',
  CreditHardBlockLiftedWebhookData
>;

/** Existing `credit.topped_up` snapshot. `provider` is absent for historical replay. */
export interface CreditToppedUpWebhookData {
  topup_id: string;
  amount_brl: string;
  payment_method: 'pix' | 'card' | 'x402' | 'manual' | 'promotion';
  provider?: 'stripe' | 'abacate_pay' | 'manual' | 'promotion';
  balance_brl: string;
}

export type CreditToppedUpWebhookEnvelope = WebhookEventEnvelope<
  'credit.topped_up',
  CreditToppedUpWebhookData
>;

/** Tyxter reversed a credit. The payer's bank can still be processing the refund. */
export type CreditRefundedWebhookData =
  | { kind: 'cash'; topup_id: string; amount_brl: string; balance_brl: string }
  | {
      kind: 'package';
      topup_id: string;
      amount_brl: string;
      balance_brl: string | null;
      quota_voided: number | null;
      quota_remaining: 0;
    };

export type CreditRefundedWebhookEnvelope = WebhookEventEnvelope<
  'credit.refunded',
  CreditRefundedWebhookData
>;

/** Organization projections. Project subscriptions retain their historical fields. */
export interface CreditLowBalanceWebhookData {
  balance_brl: string;
  threshold_brl: string;
}
export interface CreditAutoTopupTriggeredWebhookData extends CreditLowBalanceWebhookData {
  topup_id: string;
  amount_brl: string;
}
export interface CreditAutoTopupFailedWebhookData {
  topup_id: string;
  amount_brl: string;
  reason_class: 'card_declined' | 'payment_method_unavailable' | 'charge_failed';
  paused: boolean;
}
export interface CreditHardBlockReminderWebhookData extends CreditHardBlockLiftedWebhookData {
  stage: 'day_2' | 'day_7';
  hard_blocked_at: string;
  refused_calls_24h: number;
  topup_needed_brl: string;
  rental_unpaid: boolean;
}

export type CreditLowBalanceWebhookEnvelope = WebhookEventEnvelope<
  'credit.low_balance',
  CreditLowBalanceWebhookData
>;
export type CreditAutoTopupTriggeredWebhookEnvelope = WebhookEventEnvelope<
  'credit.auto_topup_triggered',
  CreditAutoTopupTriggeredWebhookData
>;
export type CreditAutoTopupFailedWebhookEnvelope = WebhookEventEnvelope<
  'credit.auto_topup_failed',
  CreditAutoTopupFailedWebhookData
>;
export type CreditHardBlockReminderWebhookEnvelope = WebhookEventEnvelope<
  'credit.hard_block_reminder',
  CreditHardBlockReminderWebhookData
>;

/** Organization endpoint subscriptions are configured in Dashboard → Notifications. */
export type PlatformWebhookEnvelope = { environment: 'production'; source_event_id: string } & (
  | CreditToppedUpWebhookEnvelope
  | CreditRefundedWebhookEnvelope
  | CreditLowBalanceWebhookEnvelope
  | CreditAutoTopupTriggeredWebhookEnvelope
  | CreditAutoTopupFailedWebhookEnvelope
  | CreditHardBlockEngagedWebhookEnvelope
  | CreditHardBlockLiftedWebhookEnvelope
  | CreditHardBlockReminderWebhookEnvelope
);

export type PlatformWebhookEventType = PlatformWebhookEnvelope['type'];
