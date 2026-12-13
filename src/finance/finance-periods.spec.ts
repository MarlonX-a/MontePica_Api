import { BadRequestException } from '@nestjs/common';
import {
  assertDateRange,
  bucketStart,
  buildSeries,
  MAX_SUMMARY_DAYS,
} from './finance-periods.js';

describe('finance periods', () => {
  describe('assertDateRange', () => {
    it('accepts a single day', () => {
      expect(() => assertDateRange('2026-03-02', '2026-03-02')).not.toThrow();
    });

    it('rejects a start date after the end date', () => {
      expect(() => assertDateRange('2026-03-03', '2026-03-02')).toThrow(
        new BadRequestException(
          'La fecha inicial no puede ser posterior a la fecha final.',
        ),
      );
    });

    it('accepts exactly the maximum number of days, including a leap year', () => {
      expect(MAX_SUMMARY_DAYS).toBe(366);
      expect(() =>
        assertDateRange('2024-01-01', '2024-12-31', MAX_SUMMARY_DAYS),
      ).not.toThrow();
    });

    it('rejects one day over the maximum', () => {
      expect(() =>
        assertDateRange('2025-01-01', '2026-01-02', MAX_SUMMARY_DAYS),
      ).toThrow(new BadRequestException('El rango no puede superar 366 días.'));
    });

    it('does not limit the length when no maximum is given', () => {
      expect(() => assertDateRange('2020-01-01', '2026-01-01')).not.toThrow();
    });
  });

  describe('bucketStart', () => {
    it('keeps the date for daily buckets', () => {
      expect(bucketStart('2026-03-04', 'day')).toBe('2026-03-04');
    });

    it('moves to the Monday of the ISO week', () => {
      expect(bucketStart('2026-03-02', 'week')).toBe('2026-03-02');
      expect(bucketStart('2026-03-08', 'week')).toBe('2026-03-02');
      expect(bucketStart('2026-03-09', 'week')).toBe('2026-03-09');
      expect(bucketStart('2026-01-01', 'week')).toBe('2025-12-29');
    });

    it('moves to the first day of the month', () => {
      expect(bucketStart('2026-02-28', 'month')).toBe('2026-02-01');
      expect(bucketStart('2026-03-01', 'month')).toBe('2026-03-01');
    });
  });

  describe('buildSeries', () => {
    const daily = [
      { date: '2026-03-02', incomeCents: 3500, expensesCents: 300 },
      { date: '2026-03-04', incomeCents: 1500, expensesCents: 1200 },
      { date: '2026-03-10', incomeCents: 4000, expensesCents: 800 },
    ];

    it('fills every day of the range with zeros when empty', () => {
      expect(buildSeries('2026-03-02', '2026-03-04', 'day', daily)).toEqual([
        {
          period: '2026-03-02',
          incomeCents: 3500,
          expensesCents: 300,
          netCents: 3200,
        },
        { period: '2026-03-03', incomeCents: 0, expensesCents: 0, netCents: 0 },
        {
          period: '2026-03-04',
          incomeCents: 1500,
          expensesCents: 1200,
          netCents: 300,
        },
      ]);
    });

    it('adds the days of each week into its Monday bucket', () => {
      expect(buildSeries('2026-03-02', '2026-03-10', 'week', daily)).toEqual([
        {
          period: '2026-03-02',
          incomeCents: 5000,
          expensesCents: 1500,
          netCents: 3500,
        },
        {
          period: '2026-03-09',
          incomeCents: 4000,
          expensesCents: 800,
          netCents: 3200,
        },
      ]);
    });

    it('starts the first bucket at the period start even before the range', () => {
      const series = buildSeries('2026-03-04', '2026-04-02', 'month', daily);
      expect(series.map((point) => point.period)).toEqual([
        '2026-03-01',
        '2026-04-01',
      ]);
      expect(series[0]).toEqual({
        period: '2026-03-01',
        incomeCents: 9000,
        expensesCents: 2300,
        netCents: 6700,
      });
    });

    it('keeps negative net values', () => {
      expect(
        buildSeries('2026-02-01', '2026-02-01', 'day', [
          { date: '2026-02-01', incomeCents: 600, expensesCents: 5000 },
        ]),
      ).toEqual([
        {
          period: '2026-02-01',
          incomeCents: 600,
          expensesCents: 5000,
          netCents: -4400,
        },
      ]);
    });
  });
});
