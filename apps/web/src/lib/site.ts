import { apiFromEnv } from './api';

/** One client per build. Throws (and so fails the build) if PUBLIC_API_URL is missing. */
export const api = apiFromEnv(import.meta.env as Record<string, string | undefined>);

let siteOnce: ReturnType<typeof api.site> | undefined;
/** Studio settings, fetched once per build and shared by every page. */
export const getSite = () => (siteOnce ??= api.site());
