type QueryValue =
  string | number | boolean | readonly (string | number | boolean)[] | null | undefined;

export function toQs(q: Record<string, QueryValue>): string {
  const entries = Object.entries(q)
    .filter(([, v]) => v != null)
    .flatMap(([k, v]) =>
      Array.isArray(v)
        ? v.map((item) => [k, String(item)] as [string, string])
        : [[k, String(v)] as [string, string]],
    );
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : '';
}

export function writeHeaders(options: {
  idempotencyKey?: string;
  traceId?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  if (options.traceId) headers['tyxter-trace-id'] = options.traceId;
  return headers;
}
