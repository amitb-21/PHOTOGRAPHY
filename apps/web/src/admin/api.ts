import { signedOut } from './session';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The whole error response, for details such as the dates in a capacity warning. */
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/admin${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check your internet and try again.');
  }
  const data = (await res.json().catch(() => null)) as
    ({ error?: { code: string; message: string } } & Record<string, unknown>) | null;
  if (res.ok) return data as T;
  const code = data?.error?.code ?? 'error';
  if (res.status === 401 && code === 'AUTH_UNAUTHORIZED') signedOut();
  throw new ApiError(
    res.status,
    code,
    data?.error?.message ?? 'Something went wrong. Try again.',
    data ?? undefined,
  );
}

export const errorText = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Try again.';
