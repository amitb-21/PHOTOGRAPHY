import { financialYearOf, todayIST } from '@studio/booking-core';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { ApiError } from '../../lib/http';
import { dashboardFromEnv } from './compose';

export const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/summary', async (c) => {
  const month = c.req.query('month') || undefined;
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new ApiError(400, 'COMMON_BAD_REQUEST', 'The month must look like 2027-01.');
  return c.json(await dashboardFromEnv(c.env).summary(month));
});

dashboardRoutes.get('/revenue', async (c) => {
  const raw = c.req.query('year');
  const year = raw ? Number(raw) : financialYearOf(todayIST());
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new ApiError(400, 'COMMON_BAD_REQUEST', 'The year must look like 2026.');
  return c.json(await dashboardFromEnv(c.env).revenue(year));
});
