import { describe, it, expect } from 'vitest';
import { buildTimeBuckets, computeHabitSavingsAnalysis } from '../habitAnalytics';
import { Transaction, TransactionType } from '../../types';

const fmt = (v: number, s: string) => `${s}${Math.round(v)}`;

describe('habitAnalytics', () => {
  it('auto-selects day, week, and month granularities and aggregates accurately', () => {
    const txs: Transaction[] = [
      { id: '1', amount: 45, type: TransactionType.EXPENSE, category: 'Dinner', date: '2026-12-01T19:00:00Z', walletId: 'w1' },
      { id: '2', amount: 18, type: TransactionType.EXPENSE, category: 'Transportation', date: '2026-12-01T21:00:00Z', walletId: 'w1' },
      { id: '3', amount: 12, type: TransactionType.EXPENSE, category: 'Snacks', date: '2026-12-03T15:00:00Z', walletId: 'w1' }
    ];

    const daily = buildTimeBuckets(txs, new Date('2026-12-01'), new Date('2026-12-07'));
    expect(daily.granularity).toBe('day');
    expect(daily.buckets.reduce((s, b) => s + b.spent, 0)).toBe(75);

    const weekly = buildTimeBuckets(txs, new Date('2026-10-01'), new Date('2026-12-05'));
    expect(weekly.granularity).toBe('week');
    expect(weekly.buckets.reduce((s, b) => s + b.spent, 0)).toBe(75);

    const monthly = buildTimeBuckets(txs, new Date('2026-01-01'), new Date('2026-12-05'));
    expect(monthly.granularity).toBe('month');
    expect(monthly.buckets.reduce((s, b) => s + b.spent, 0)).toBe(75);
  });

  it('computes per-event averages, trade-off levers, and cut-back savings', () => {
    const expenses: Transaction[] = [
      { id: '1', amount: 45, type: TransactionType.EXPENSE, category: 'Dinner', date: '2026-11-10T19:00:00Z', walletId: 'w1', eventId: 'ev1' },
      { id: '2', amount: 18, type: TransactionType.EXPENSE, category: 'Transportation', date: '2026-11-10T21:00:00Z', walletId: 'w1', eventId: 'ev1' },
      { id: '3', amount: 12, type: TransactionType.EXPENSE, category: 'Snacks', date: '2026-11-10T22:00:00Z', walletId: 'w1', eventId: 'ev1' },
      { id: '4', amount: 55, type: TransactionType.EXPENSE, category: 'Dinner', date: '2026-11-24T19:00:00Z', walletId: 'w1', eventId: 'ev2' },
      { id: '5', amount: 20, type: TransactionType.EXPENSE, category: 'Transportation', date: '2026-11-24T21:00:00Z', walletId: 'w1', eventId: 'ev2' }
    ];

    const res = computeHabitSavingsAnalysis({
      expenses,
      events: [],
      diffDays: 30,
      dailyBurnRate: 50,
      currentBalance: 1000,
      cutPercent: 20,
      formatMoney: fmt,
      currencySymbol: '$'
    });

    expect(res.totalSpent).toBe(150);
    expect(res.eventCount).toBe(2);
    expect(res.avgPerEvent).toBe(75);
    expect(res.categoryBreakdown[0].category).toBe('Dinner');
    expect(res.categoryBreakdown[0].amount).toBe(100);
    expect(res.levers.length).toBeGreaterThanOrEqual(3);
    expect(res.cutSimulation.periodSaved).toBe(30);
    expect(res.cutSimulation.monthlySaved).toBe(30);
    expect(res.cutSimulation.yearlySaved).toBe(365);
  });
});
