/** The customer's side of the API: JSON in, JSON out, and one kind of error that keeps the server's code and details. */
export class BookingError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'BookingError';
  }
}

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  /** `keepalive`: the request is finished even if the page closes meanwhile (small bodies only). */
  options: { keepalive?: boolean } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      keepalive: options.keepalive,
      cache: 'no-store',
      // a page may be `no-referrer` (the gallery); without this its writes would carry no Origin
      referrerPolicy: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new BookingError(
      'OFFLINE',
      'We could not reach the studio. Check your connection and try again.',
      0,
    );
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const { code, message, ...extra } = (data?.error ?? {}) as Record<string, unknown>;
    throw new BookingError(
      typeof code === 'string' ? code : 'UNKNOWN',
      typeof message === 'string' ? message : 'Something went wrong. Please try again.',
      res.status,
      extra,
    );
  }
  return data as T;
}

export const asError = (e: unknown) =>
  e instanceof BookingError ? e : new BookingError('UNKNOWN', 'Something went wrong. Please try again.', 0);
