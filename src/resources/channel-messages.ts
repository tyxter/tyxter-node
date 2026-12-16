import type { DryRunVerdict, MessageResponse } from '../contracts.js';
import {
  InstagramMessage,
  type InstagramMediaMessageInput,
  type InstagramTextMessageInput,
  WhatsAppChannelMessage,
  type WhatsAppChannelMediaMessageInput,
  type WhatsAppChannelTextMessageInput,
  WhatsAppMessage,
  type WhatsAppFlowMessageInput,
  type WhatsAppInteractiveMessageInput,
  type WhatsAppMediaMessageInput,
  type WhatsAppTemplateMessageInput,
  type WhatsAppTextMessageInput,
  type WhatsAppTtsAudioMessageInput,
} from '../message-builders.js';
import type {
  AnyCreateMessageOptions,
  CreateMessageOptions,
  CreateMessageResult,
  DryRunMessageOptions,
  MessagesResource,
} from './messages.js';

export class WhatsAppMessagesResource {
  constructor(private readonly messages: MessagesResource) {}

  sendText(input: WhatsAppTextMessageInput, options: DryRunMessageOptions): Promise<DryRunVerdict>;
  sendText(
    input: WhatsAppTextMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendText(
    input: WhatsAppTextMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendText(
    input: WhatsAppTextMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.text(input), options);
  }

  sendMedia(
    input: WhatsAppMediaMessageInput,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendMedia(
    input: WhatsAppMediaMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendMedia(
    input: WhatsAppMediaMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendMedia(
    input: WhatsAppMediaMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.media(input), options);
  }

  sendAudioFromText(
    input: WhatsAppTtsAudioMessageInput,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendAudioFromText(
    input: WhatsAppTtsAudioMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendAudioFromText(
    input: WhatsAppTtsAudioMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendAudioFromText(
    input: WhatsAppTtsAudioMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.audioFromText(input), options);
  }

  sendTemplate(
    input: WhatsAppTemplateMessageInput,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendTemplate(
    input: WhatsAppTemplateMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendTemplate(
    input: WhatsAppTemplateMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendTemplate(
    input: WhatsAppTemplateMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.template(input), options);
  }

  sendInteractive(
    input: WhatsAppInteractiveMessageInput,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendInteractive(
    input: WhatsAppInteractiveMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendInteractive(
    input: WhatsAppInteractiveMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendInteractive(
    input: WhatsAppInteractiveMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.interactive(input), options);
  }

  sendFlow(input: WhatsAppFlowMessageInput, options: DryRunMessageOptions): Promise<DryRunVerdict>;
  sendFlow(
    input: WhatsAppFlowMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendFlow(
    input: WhatsAppFlowMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendFlow(
    input: WhatsAppFlowMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(WhatsAppMessage.flow(input), options);
  }
}

export class InstagramMessagesResource {
  constructor(private readonly messages: MessagesResource) {}

  sendText(input: InstagramTextMessageInput, options: DryRunMessageOptions): Promise<DryRunVerdict>;
  sendText(
    input: InstagramTextMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendText(
    input: InstagramTextMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendText(
    input: InstagramTextMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(InstagramMessage.text(input), options);
  }

  sendMedia(
    input: InstagramMediaMessageInput,
    options: DryRunMessageOptions,
  ): Promise<DryRunVerdict>;
  sendMedia(
    input: InstagramMediaMessageInput,
    options?: CreateMessageOptions,
  ): Promise<MessageResponse>;
  sendMedia(
    input: InstagramMediaMessageInput,
    options?: AnyCreateMessageOptions,
  ): Promise<CreateMessageResult>;
  async sendMedia(
    input: InstagramMediaMessageInput,
    options: AnyCreateMessageOptions = {},
  ): Promise<CreateMessageResult> {
    return this.messages.create(InstagramMessage.media(input), options);
  }
}

/** @deprecated WhatsApp Channel publishing is unsupported and returns invalid_message_request. */
export class WhatsAppChannelsResource {
  constructor(private readonly messages: MessagesResource) {}

  /** @deprecated Unsupported by the public API; returns invalid_message_request. */
  async publishText(
    input: WhatsAppChannelTextMessageInput,
    options: CreateMessageOptions = {},
  ): Promise<MessageResponse> {
    return this.messages.create(WhatsAppChannelMessage.text(input), options);
  }

  /** @deprecated Unsupported by the public API; returns invalid_message_request. */
  async publishMedia(
    input: WhatsAppChannelMediaMessageInput,
    options: CreateMessageOptions = {},
  ): Promise<MessageResponse> {
    return this.messages.create(WhatsAppChannelMessage.media(input), options);
  }
}
