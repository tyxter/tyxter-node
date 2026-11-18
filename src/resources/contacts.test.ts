import { describe, expect, it } from 'vitest';
import { captureSandboxResponse } from '../../test/resource-capture.test-fixtures.js';

function withCapture(
  responseBody: unknown = { object: 'list', data: [], imported: 0, skipped: 0 },
) {
  return captureSandboxResponse(responseBody);
}

describe('ContactsResource.bulkImport', () => {
  it('POSTs /v1/contacts/bulk-import with the request body and forwards idempotency-key', async () => {
    const { client, calls } = withCapture();
    await client.contacts.bulkImport(
      { rows: [{ phone: '+5511999999991' }, { phone: '+5511999999992' }] },
      { idempotencyKey: 'idem_bulk_1' },
    );
    expect(calls[0]?.url).toBe('http://test/v1/contacts/bulk-import');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem_bulk_1');
    expect(calls[0]?.headers['authorization']).toContain('tx_sandbox_');
    const body = JSON.parse(calls[0]?.body ?? '{}') as Record<string, unknown>;
    expect(body).toEqual({ rows: [{ phone: '+5511999999991' }, { phone: '+5511999999992' }] });
  });

  it('forwards tyxter-trace-id when traceId option is supplied', async () => {
    const { client, calls } = withCapture();
    await client.contacts.bulkImport(
      { rows: [{ phone: '+5511999999991' }] },
      { traceId: 'trc_abc' },
    );
    expect(calls[0]?.headers['tyxter-trace-id']).toBe('trc_abc');
  });

  it('omits idempotency-key and tyxter-trace-id headers when no options supplied', async () => {
    const { client, calls } = withCapture();
    await client.contacts.bulkImport({ rows: [{ phone: '+5511999999991' }] });
    expect(calls[0]?.headers['idempotency-key']).toBeUndefined();
    expect(calls[0]?.headers['tyxter-trace-id']).toBeUndefined();
  });

  it('POSTs /v1/contacts/:id/export and forwards the idempotency key', async () => {
    const { client, calls } = withCapture();
    await client.contacts.export('ct_1', { idempotencyKey: 'idem-export' });
    expect(calls[0]?.url).toBe('http://test/v1/contacts/ct_1/export');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem-export');
  });

  it('DELETEs /v1/contacts/:id and forwards the idempotency key on erase', async () => {
    const { client, calls } = withCapture();
    await client.contacts.erase('ct_1', { idempotencyKey: 'idem-erase' });
    expect(calls[0]?.url).toBe('http://test/v1/contacts/ct_1');
    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.headers['idempotency-key']).toBe('idem-erase');
  });
});
