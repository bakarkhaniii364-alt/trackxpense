import { describe, it, expect } from 'vitest';
import { PredictiveEngine } from '../PredictiveEngine';
import { AppData, TransactionType } from '../../types';

describe('PredictiveEngine', () => {
  const createBaseData = (): AppData => ({
    transactions: [],
    wallets: [{ id: 'w1', name: 'Main', type: 'STANDARD', currency: 'BDT' }],
    categories: [],
    settings: {
      currencySymbol: 'BDT',
      budgetLimits: {},
      debtReminders: false,
      privacyMode: false
    },
    profile: { name: 'Test User' },
    debts: [],
    subscriptions: [],
    provisions: [],
    templates: [],
    lastUsedCategoryMap: {}
  });

  describe('getRunwayDays', () => {
    it('returns 0 when balance is 0 or negative', () => {
      const data = createBaseData();
      expect(PredictiveEngine.getRunwayDays(data, 0)).toBe(0);
      expect(PredictiveEngine.getRunwayDays(data, -500)).toBe(0);
    });

    it('returns safe default (90) when positive balance but zero expense history', () => {
      const data = createBaseData();
      expect(PredictiveEngine.getRunwayDays(data, 10000)).toBe(90);
    });

    it('accurately calculates runway days based on daily burn rate', () => {
      const data = createBaseData();
      const today = new Date().toISOString().split('T')[0];
      data.transactions = [
        {
          id: 't1',
          walletId: 'w1',
          amount: 100,
          type: TransactionType.EXPENSE,
          category: 'Food',
          date: `${today}T12:00:00Z`
        }
      ];

      // Balance = 1000, daily burn = 100 -> Runway = 10 days
      expect(PredictiveEngine.getRunwayDays(data, 1000)).toBe(10);
    });
  });

  describe('detectAnomalies', () => {
    it('detects spending that is > 1.5x of moving category average', () => {
      const data = createBaseData();
      const today = new Date().toISOString().split('T')[0];
      
      data.transactions = [
        // Historical normal spend
        { id: 't1', walletId: 'w1', amount: 50, type: TransactionType.EXPENSE, category: 'Dining', date: '2026-08-01T12:00:00Z' },
        { id: 't2', walletId: 'w1', amount: 50, type: TransactionType.EXPENSE, category: 'Dining', date: '2026-08-02T12:00:00Z' },
        // Today spike
        { id: 't3', walletId: 'w1', amount: 200, type: TransactionType.EXPENSE, category: 'Dining', date: `${today}T15:00:00Z` }
      ];

      const anomalies = PredictiveEngine.detectAnomalies(data);
      expect(anomalies.length).toBe(1);
      expect(anomalies[0].id).toBe('t3');
    });
  });

  describe('detectPaydayCycles', () => {
    it('identifies repeating income dates', () => {
      const data = createBaseData();
      data.transactions = [
        { id: 'i1', walletId: 'w1', amount: 50000, type: TransactionType.INCOME, category: 'Salary', date: '2026-06-01T10:00:00Z' },
        { id: 'i2', walletId: 'w1', amount: 50000, type: TransactionType.INCOME, category: 'Salary', date: '2026-07-01T10:00:00Z' },
        { id: 'i3', walletId: 'w1', amount: 50000, type: TransactionType.INCOME, category: 'Salary', date: '2026-08-01T10:00:00Z' }
      ];

      const cycle = PredictiveEngine.detectPaydayCycles(data);
      expect(cycle).not.toBeNull();
      expect(cycle?.day).toBe(1);
      expect(cycle?.confidence).toBe('HIGH');
    });
  });

  describe('Phase 1 Events & Baseline Isolation', () => {
    it('excludes isolated event expenses from runway calculation', () => {
      const data = createBaseData();
      data.events = [
        {
          id: 'ev_tour',
          name: 'Cox Bazar Tour',
          startDate: '2026-12-01',
          budget: 10000,
          excludeFromBaseline: true,
          isActive: true
        }
      ];
      data.transactions = [
        { id: 't1', walletId: 'w1', amount: 100, type: TransactionType.EXPENSE, category: 'Lunch', date: '2026-12-01T12:00:00Z' },
        { id: 't2', walletId: 'w1', amount: 5000, type: TransactionType.EXPENSE, category: 'Dinner', date: '2026-12-01T20:00:00Z', eventId: 'ev_tour' }
      ];

      // Without isolation, daily burn would be 5100 -> runway 0. With isolation, daily burn is 100 -> runway 10.
      expect(PredictiveEngine.getRunwayDays(data, 1000)).toBe(10);
      expect(PredictiveEngine.getDailyBaselineSpent(data, '2026-12-01')).toBe(100);
    });

    it('computes accurate EventSummary totals, daily average, and category breakdown', () => {
      const data = createBaseData();
      data.events = [
        {
          id: 'ev_tour',
          name: 'Cox Bazar Tour',
          startDate: '2026-12-01',
          budget: 4000,
          excludeFromBaseline: true,
          isActive: false
        }
      ];
      data.transactions = [
        { id: 't1', walletId: 'w1', amount: 1500, type: TransactionType.EXPENSE, category: 'Transport', date: '2026-12-01T08:00:00Z', eventId: 'ev_tour' },
        { id: 't2', walletId: 'w1', amount: 500, type: TransactionType.EXPENSE, category: 'Snacks', date: '2026-12-02T14:00:00Z', eventId: 'ev_tour' }
      ];

      const summary = PredictiveEngine.getEventSummary(data, 'ev_tour');
      expect(summary.totalSpent).toBe(2000);
      expect(summary.transactionCount).toBe(2);
      expect(summary.activeDays).toBe(2);
      expect(summary.dailyAverage).toBe(1000);
      expect(summary.budgetProgress).toBe(50);
      expect(summary.isOverBudget).toBe(false);
      expect(summary.categoryBreakdown[0]).toEqual({ category: 'Transport', amount: 1500, percent: 75 });
      expect(summary.categoryBreakdown[1]).toEqual({ category: 'Snacks', amount: 500, percent: 25 });
    });
  });
});
