import { describe, it, expect } from 'vitest';
import { PacingAndHabitsEngine } from '../PacingAndHabitsEngine';
import { AppData, Category, TransactionType } from '../../types';

function makePhase4Data(overrides?: Partial<AppData>): AppData {
  return {
    wallets: [{ id: 'main', name: 'Main', type: 'STANDARD', includeInSpendable: true }],
    transactions: [
      { id: 't1', amount: 1200, type: TransactionType.EXPENSE, category: Category.FOOD_DELIVERY, date: '2026-12-03T23:30:00', walletId: 'main' },
      { id: 't2', amount: 800, type: TransactionType.EXPENSE, category: Category.ENTERTAINMENT, date: '2026-12-05T20:00:00', walletId: 'main', eventId: 'ev1' },
      { id: 't3', amount: 500, type: TransactionType.EXPENSE, category: Category.LUNCH, date: '2026-12-02T13:00:00', walletId: 'main' },
      { id: 't4', amount: 15000, type: TransactionType.EXPENSE, category: Category.SHOPPING, date: '2026-12-02T14:00:00', walletId: 'main', isOutlier: true }
    ],
    debts: [],
    categories: [
      { id: 'c1', name: Category.LUNCH, type: TransactionType.EXPENSE, isEssential: true },
      { id: 'c2', name: Category.FOOD_DELIVERY, type: TransactionType.EXPENSE, isEssential: false },
      { id: 'c3', name: Category.ENTERTAINMENT, type: TransactionType.EXPENSE, isEssential: false },
      { id: 'c4', name: Category.SHOPPING, type: TransactionType.EXPENSE, isEssential: false }
    ],
    currentWalletId: 'main',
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
        [Category.FOOD_DELIVERY]: { limit: 2000, period: 'MONTHLY', monthEndPolicy: 'sweep', sweepTargetBucketId: 'g1' },
        [Category.ENTERTAINMENT]: { limit: 2000, period: 'MONTHLY', monthEndPolicy: 'rollover', rolloverAmount: 500 },
        [Category.SHOPPING]: { limit: 3000, period: 'MONTHLY', monthEndPolicy: 'reset' }
      },
      hasOnboarded: true
    },
    profile: { name: 'Student', monthlyGoal: 10000, dailyGoal: 400 },
    provisions: [],
    lastUsedCategoryMap: {},
    balanceHistory: [],
    templates: [],
    streaks: {},
    recurringRules: [],
    events: [
      { id: 'ev1', name: 'Date - Dec 5', category: 'Date & Outing', startDate: '2026-12-05', excludeFromBaseline: false, isActive: false },
      { id: 'ev2', name: 'Date - Nov 10', category: 'Date & Outing', startDate: '2026-11-10', excludeFromBaseline: false, isActive: false },
      { id: 'ev3', name: 'Date - Nov 22', category: 'Date & Outing', startDate: '2026-11-22', excludeFromBaseline: false, isActive: false }
    ],
    incomeStreams: [],
    goalBuckets: [
      { id: 'g1', name: 'Phone', targetAmount: 20000, savedAmount: 5000, priority: 1, createdAt: '2026-10-01T00:00:00Z' }
    ],
    ...overrides
  };
}

describe('PacingAndHabitsEngine (Phase 4 Pacing, Month-End Close & Habit Intelligence)', () => {
  const now = new Date('2026-12-06T12:00:00');

  it('computes category pacing comparing % spent against % of month elapsed and excludes outliers by default', () => {
    const data = makePhase4Data();
    const pacing = PacingAndHabitsEngine.computeCategoryPacing(data, now, false);

    const fp = pacing.find(p => p.category === Category.FOOD_DELIVERY)!;
    expect(fp.effectiveCap).toBe(2000);
    expect(fp.spent).toBe(1200);
    expect(fp.pctSpent).toBe(60);
    expect(fp.status).toBe('ahead'); // 60% spent at ~19% of month

    const ent = pacing.find(p => p.category === Category.ENTERTAINMENT)!;
    expect(ent.effectiveCap).toBe(2500); // 2000 + 500 rollover
    expect(ent.spent).toBe(800);

    const shop = pacing.find(p => p.category === Category.SHOPPING)!;
    expect(shop.spent).toBe(0); // 15,000 outlier excluded
  });

  it('executes month-end reset, rollover, and sweep into goal bucket accurately', () => {
    const data = makePhase4Data();
    const result = PacingAndHabitsEngine.runMonthEndClose(data, '2026-12');

    // Food Delivery: 2000 cap - 1200 spent = 800 swept to Phone bucket (5000 -> 5800)
    expect(result.totalSwept).toBe(800);
    expect(result.updatedGoalBuckets.find(b => b.id === 'g1')?.savedAmount).toBe(5800);
    expect(result.updatedBudgetLimits[Category.FOOD_DELIVERY].rolloverAmount).toBe(0);

    // Entertainment: 2500 effective cap - 800 spent = 1700 rolled over
    expect(result.totalRolledOver).toBe(1700);
    expect(result.updatedBudgetLimits[Category.ENTERTAINMENT].rolloverAmount).toBe(1700);

    // Shopping: reset -> rolloverAmount 0
    expect(result.updatedBudgetLimits[Category.SHOPPING].rolloverAmount).toBe(0);
  });

  it('tracks MoM event frequency vs intensity (instances vs avg cost per instance)', () => {
    const data = makePhase4Data({
      transactions: [
        { id: 'n1', amount: 1000, type: TransactionType.EXPENSE, category: Category.DINNER, date: '2026-11-10T19:00:00Z', walletId: 'main', eventId: 'ev2' },
        { id: 'n2', amount: 1400, type: TransactionType.EXPENSE, category: Category.DINNER, date: '2026-11-22T19:00:00Z', walletId: 'main', eventId: 'ev3' },
        { id: 'd1', amount: 800, type: TransactionType.EXPENSE, category: Category.DINNER, date: '2026-12-05T19:00:00Z', walletId: 'main', eventId: 'ev1' }
      ]
    });

    const mom = PacingAndHabitsEngine.computeEventFrequencyVsIntensity(data, 'Date & Outing', 3, now);
    const nov = mom.find(m => m.monthKey === '2026-11')!;
    const dec = mom.find(m => m.monthKey === '2026-12')!;

    expect(nov.instanceCount).toBe(2);
    expect(nov.avgCostPerInstance).toBe(1200);
    expect(dec.instanceCount).toBe(1);
    expect(dec.avgCostPerInstance).toBe(800);
  });

  it('computes 3-month rolling baseline excluding outliers by default', () => {
    const data = makePhase4Data({
      transactions: [
        { id: 'm1', amount: 3000, type: TransactionType.EXPENSE, category: Category.LUNCH, date: '2026-10-10T12:00:00Z', walletId: 'main' },
        { id: 'm2', amount: 6000, type: TransactionType.EXPENSE, category: Category.LUNCH, date: '2026-11-10T12:00:00Z', walletId: 'main' },
        { id: 'm3', amount: 9000, type: TransactionType.EXPENSE, category: Category.LUNCH, date: '2026-12-02T12:00:00Z', walletId: 'main' },
        { id: 'm4', amount: 20000, type: TransactionType.EXPENSE, category: Category.SHOPPING, date: '2026-12-03T12:00:00Z', walletId: 'main', isOutlier: true }
      ]
    });

    const baseline = PacingAndHabitsEngine.computeThreeMonthRollingBaseline(data, false, 3, now);
    expect(baseline.currentMonthSpent).toBe(9000);
    expect(baseline.currentBaselineAvg).toBe(6000); // (3000 + 6000 + 9000) / 3
  });

  it('builds weekday vs weekend & time-of-day trigger heatmap for non-essential spending', () => {
    const data = makePhase4Data();
    const heatmap = PacingAndHabitsEngine.computeTimeTriggerHeatmap(data, false);

    // Essential Lunch (500) and Outlier Shopping (15000) excluded; remaining: Food Delivery 1200 (Thu 23:30 weekday late-night) + Entertainment 800 (Sat 20:00 weekend evening)
    expect(heatmap.totalNonEssential).toBe(2000);
    expect(heatmap.weekdayTotal).toBe(1200);
    expect(heatmap.weekendTotal).toBe(800);
    expect(heatmap.topLeak?.dayType).toBe('weekday');
    expect(heatmap.topLeak?.block).toBe('late-night');
    expect(heatmap.topLeak?.amount).toBe(1200);
  });
});
