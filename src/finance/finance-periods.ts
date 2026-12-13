import { BadRequestException } from '@nestjs/common';
import {
  type FinanceGroupBy,
  type FinanceSeriesPoint,
} from './types/finance.types.js';

export const MAX_SUMMARY_DAYS = 366;

const DAY_MS = 86_400_000;

// Business dates are calendar dates (YYYY-MM-DD); UTC arithmetic avoids DST shifts.
const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function assertDateRange(
  from: string,
  to: string,
  maxDays?: number,
): void {
  if (from > to)
    throw new BadRequestException(
      'La fecha inicial no puede ser posterior a la fecha final.',
    );
  const days = (toUtc(to) - toUtc(from)) / DAY_MS + 1;
  if (maxDays !== undefined && days > maxDays)
    throw new BadRequestException(`El rango no puede superar ${maxDays} días.`);
}

export function bucketStart(date: string, groupBy: FinanceGroupBy): string {
  if (groupBy === 'month') return `${date.slice(0, 7)}-01`;
  if (groupBy === 'day') return date;
  const ms = toUtc(date);
  const daysSinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return fromUtc(ms - daysSinceMonday * DAY_MS);
}

function nextBucket(start: string, groupBy: FinanceGroupBy): string {
  if (groupBy === 'day') return fromUtc(toUtc(start) + DAY_MS);
  if (groupBy === 'week') return fromUtc(toUtc(start) + 7 * DAY_MS);
  const [year, month] = start.split('-').map(Number);
  return fromUtc(Date.UTC(year, month, 1));
}

/** Adds daily amounts into contiguous buckets covering [from, to]; empty buckets are zero. */
export function buildSeries(
  from: string,
  to: string,
  groupBy: FinanceGroupBy,
  daily: ReadonlyArray<{
    date: string;
    incomeCents: number;
    expensesCents: number;
  }>,
): FinanceSeriesPoint[] {
  const buckets = new Map<string, { income: number; expenses: number }>();
  for (
    let period = bucketStart(from, groupBy);
    period <= to;
    period = nextBucket(period, groupBy)
  )
    buckets.set(period, { income: 0, expenses: 0 });
  for (const day of daily) {
    const bucket = buckets.get(bucketStart(day.date, groupBy));
    if (!bucket) continue;
    buckets.set(bucketStart(day.date, groupBy), {
      income: bucket.income + day.incomeCents,
      expenses: bucket.expenses + day.expensesCents,
    });
  }
  return [...buckets].map(([period, { income, expenses }]) => ({
    period,
    incomeCents: income,
    expensesCents: expenses,
    netCents: income - expenses,
  }));
}
