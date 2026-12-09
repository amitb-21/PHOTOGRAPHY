import { useCallback } from 'react';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { ApiError, errorText } from './api';

/**
 * Server data in the admin: one query per resource, cached by key. Screens show what they have at once and
 * refetch on every visit. A failed read is retried twice for network or server trouble, never for a 4xx.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 0,
      refetchOnWindowFocus: false, // an open form must not change under the owner's hands
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
    },
  },
});

/**
 * Read one resource. `reload` fetches it again (call it after saving); `setData` replaces the cached copy
 * (an optimistic change that the caller puts back if saving fails).
 */
export function useResource<T>(key: readonly unknown[], load: () => Promise<T>) {
  const query = useQuery({ queryKey: key, queryFn: load });
  const keyText = JSON.stringify(key);
  const setData = useCallback(
    (next: T | null | ((prev: T | null) => T | null)) =>
      queryClient.setQueryData<T | null>(key, (old) =>
        typeof next === 'function' ? (next as (p: T | null) => T | null)(old ?? null) : next,
      ),
    [keyText],
  );
  return {
    data: (query.data ?? null) as T | null,
    error: query.isError ? errorText(query.error) : '',
    reload: async () => {
      await query.refetch();
    },
    setData,
  };
}
