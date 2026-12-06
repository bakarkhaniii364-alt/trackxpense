import { describe, it, expect } from 'vitest';
import { GuardrailsEngine } from '../GuardrailsEngine';
import { AppData, Category, GoalBucket, TransactionType } from '../../types';

function makeBaseData(overrides?: Partial<AppData>): AppData {
  return {
    wallets: [
      { id: 'cash', name: 'Cash', type: 'STANDARD', includeInSpendable: true },
      { id: 'savings', name: 'Savings', type: 'STANDARD', includeInSpendable: false }
    ],
    transactions: [
      { id: 'inc1', amount: 15000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01T08:00:00Z', walletId: 'cash' },
      { id: 'inc2', amount: 20000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01T08:00:00Z', walletId: 'savings' }
    ],
    debts: [],
    categories: [
      { id: 'c1', name: Category.LUNCH, type: TransactionType.EXPENSE, isEssential: true },
      { id: 'c2', name: Category.FOOD_DELIVERY, type: TransactionType.EXPENSE, isEssential: false },
      { id: 'c3', name: Category.SHOPPING, type: TransactionType.EXPENSE, isEssential: false }
    ],
    currentWalletId: 'cash',
    settings: {
      theme: 'amber',
      darkMode: true,
      notificationsEnabled: false,
      expenseReminders: false,
      debtReminders: false,
      privacyMode: false,
      lastOpened: '2026-12-04T06:00:00Z',
      currencySymbol: '৳',
      budgetLimits: {
        [Category.FOOD_DELIVERY]: { limit: 2000, period: 'MONTHLY' }
      },
      hasOnboarded: true
    },
    profile: {
      name: 'Student',
      monthlyGoal: 12000,
      dailyGoal: 500,
      lifestyleDailyEstimate: 500,
      essentialDailyEstimate: 250
    },
    provisions: [{ id: 'p1', name: 'Hall Dining', amount: 2000, date: '2026-12-10' }],
    lastUsedCategoryMap: {},
    balanceHistory: [],
    templates: [],
    streaks: {},
    recurringRules: [],
    events: [],
    incomeStreams: [],
    goalBuckets: [
      {
        id: 'g1',
        name: 'New Phone',
        targetAmount: 20000,
        savedAmount: 5000,
        targetDate: '2027-02-04',
        priority: 1,
        createdAt: '2026-11-01T00:00:00Z'
      }
    ],
    ...overrides
  };
}

describe('GuardrailsEngine (Phase 3 Virtual Buckets, Safe-to-Spend & Dual Runway)', () => {
  const now = new Date('2026-12-04T12:00:00Z');

  it('computes Safe-to-Spend excluding savings wallets, deducting unlinked buckets & upcoming bills, with month-end fallback', () => {
    const data = makeBaseData();
    const safe = GuardrailsEngine.getSafeToSpend(data, now);

    // Liquid cash = 15000 (savings 20000 excluded), unlinked bucket = 5000, upcoming bill = 2000 => 8000
    expect(safe.liquidWalletsTotal).toBe(15000);
    expect(safe.virtualBucketsTotal).toBe(5000);
    expect(safe.upcomingBillsTotal).toBe(2000);
    expect(safe.spendablePool).toBe(8000);
    expect(safe.horizonSource).toBe('month-end');
    expect(safe.horizonDays).toBe(28); // Dec 4..Dec 31 inclusive
    expect(safe.dailySafeLimit).toBeCloseTo(8000 / 28, 1);
    expect(safe.needsEmergencyRaid).toBe(false);
  });

  it('uses active income stream payday when available and custom fallback date when paused', () => {
    const withPayday = makeBaseData({
      incomeStreams: [
        {
          id: 's1',
          name: 'Allowance',
          mode: 'calendar',
          cadence: 'MONTHLY',
          nextPayday: '2026-12-14',
          expectedAmount: 10000,
          walletId: 'cash',
          category: Category.SALARY,
          isPaused: false,
          createdAt: '2026-11-01T00:00:00Z'
        }
      ]
    });
    const safePayday = GuardrailsEngine.getSafeToSpend(withPayday, now);
    expect(safePayday.horizonSource).toBe('payday');
    expect(safePayday.horizonDays).toBe(10);

    const withCustomFallback = makeBaseData({
      settings: { ...makeBaseData().settings, fallbackHorizonDate: '2026-12-24' }
    });
    const safeCustom = GuardrailsEngine.getSafeToSpend(withCustomFallback, now);
    expect(safeCustom.horizonSource).toBe('custom');
    expect(safeCustom.horizonDays).toBe(20);
  });

  it('detects emergency raid when overspending pushes spendable pool below zero', () => {
    const data = makeBaseData({
      transactions: [
        { id: 'inc1', amount: 6000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01T08:00:00Z', walletId: 'cash' }
      ]
    });
    // Liquid = 6000, bucket = 5000, provision = 2000 => spendable = -1000
    const safe = GuardrailsEngine.getSafeToSpend(data, now);
    expect(safe.spendablePool).toBe(-1000);
    expect(safe.needsEmergencyRaid).toBe(true);
    expect(safe.raidShortfall).toBe(1000);

    const { updatedBucket, raidedAmount } = GuardrailsEngine.raidBucket(data.goalBuckets![0], safe.raidShortfall);
    expect(raidedAmount).toBe(1000);
    expect(updatedBucket.savedAmount).toBe(4000);
  });

  it('computes dual runway (Lifestyle vs Survival) with cold-start blending', () => {
    const data = makeBaseData();
    const runway = GuardrailsEngine.getDualRunway(data, now);
    // Cold-start (0 expense days tracked) uses estimates: 500 lifestyle / 250 essential on 8000 pool
    expect(runway.isColdStart).toBe(true);
    expect(runway.lifestyleDailyBurn).toBe(500);
    expect(runway.essentialDailyBurn).toBe(250);
    expect(runway.lifestyleDays).toBe(16);
    expect(runway.survivalDays).toBe(32);
  });

  it('spends from bucket without double-counting and calculates surplus / overage cleanly', () => {
    const bucket: GoalBucket = {
      id: 'g1',
      name: 'Phone',
      targetAmount: 20000,
      savedAmount: 20000,
      createdAt: '2026-09-01T00:00:00Z'
    };

    const underBudget = GuardrailsEngine.spendFromBucket(bucket, {
      actualCost: 18000,
      walletId: 'cash'
    });
    expect(underBudget.updatedBucket.savedAmount).toBe(0);
    expect(underBudget.updatedBucket.isCompleted).toBe(true);
    expect(underBudget.transaction.isOutlier).toBe(true);
    expect(underBudget.surplus).toBe(2000);
    expect(underBudget.overage).toBe(0);

    const overBudget = GuardrailsEngine.spendFromBucket(bucket, {
      actualCost: 22000,
      walletId: 'cash'
    });
    expect(overBudget.surplus).toBe(0);
    expect(overBudget.overage).toBe(2000);
  });

  it('simulates all 4 pre-spend impacts (daily safe limit, dual runway, category pacing, goal slip)', () => {
    const data = makeBaseData();
    const sim = GuardrailsEngine.simulatePreSpend(data, 1500, Category.FOOD_DELIVERY, now);

    expect(sim.dailySafeDrop).toBeGreaterThan(0);
    expect(sim.lifestyleDaysLost).toBeGreaterThan(0);
    expect(sim.survivalDaysLost).toBeGreaterThan(0);
    expect(sim.categoryPacing?.hasCap).toBe(true);
    expect(sim.categoryPacing?.pctAfter).toBe(75);
    expect(sim.categoryPacing?.breaksPace).toBe(true);
    expect(sim.topGoalImpact?.goalName).toBe('New Phone');
    expect(sim.topGoalImpact?.slipDays).toBeGreaterThan(0);
  });
});
