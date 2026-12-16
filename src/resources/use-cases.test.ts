import { describe, expect, it, vi } from 'vitest';

import { Tyxter } from '../client.js';
import type { UseCaseChecklistResponse } from '../contracts.js';

type CapturedCall = { url: string; method: string; body: string | undefined };

function withCapture(responseBody: unknown) {
  const calls: CapturedCall[] = [];
  const fetchImpl = vi.fn(
    async (url: string, init: { method?: string; body?: string; signal?: unknown }) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body });
      return new Response(JSON.stringify(responseBody), {
        status: 200,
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

describe('UseCasesResource', () => {
  it('retrieveChecklist GETs the encoded use-case slug and returns the typed checklist', async () => {
    const fixture: UseCaseChecklistResponse = {
      object: 'use_case_checklist',
      use_case: 'send-a-marketing-campaign-from-your-app',
      environment: 'production',
      ready: false,
      items: [
        {
          id: 'whatsapp_connection',
          status: 'missing',
          summary: 'Connect your WhatsApp account to send in production.',
          resolve: {
            by: 'person',
            url: 'https://tyxter.com/connect-whatsapp?organization_id=org_1&project_id=prj_1',
          },
          details: {},
        },
        {
          id: 'recipients',
          status: 'unknown',
          summary: 'Use an API key with contacts:read permission to check this requirement.',
          resolve: {
            by: 'agent',
            docs_url:
              'https://tyxter.com/docs/use-cases/send-a-marketing-campaign-from-your-app#1-get-a-production-key',
          },
          details: { missing_scopes: ['contacts:read'] },
        },
      ],
    };
    const { client, calls } = withCapture(fixture);

    const result = await client.useCases.retrieveChecklist('send a/campaign');

    expect(calls[0]?.url).toBe('http://test/v1/use-cases/send%20a%2Fcampaign/checklist');
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.body).toBeUndefined();
    expect(result).toEqual(fixture);
  });
});
