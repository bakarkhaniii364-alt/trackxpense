import { AppData, Category, GoalBucket, Transaction, TransactionType } from '../types';
import { LedgerEngine } from './LedgerEngine';
import { IncomeEngine } from './IncomeEngine';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface SafeToSpendResult {
  liquidWalletsTotal: number;
  virtualBucketsTotal: number;
  upcomingBillsTotal: number;
  spendablePool: number;
  horizonDays: number;
  horizonSource: 'payday' | 'custom' | 'month-end';
  horizonLabel: string;
  dailySafeLimit: number;
  needsEmergencyRaid: boolean;
  raidShortfall: number;
}

export interface DualRunwayResult {
  spendablePool: number;
  lifestyleDays: number;
  survivalDays: number;
  lifestyleDailyBurn: number;
  essentialDailyBurn: number;
  isColdStart: boolean;
  daysTracked: number;
  actualWeight: number;
}

export interface BucketCatchUpResult {
  remaining: number;
  progressPct: number;
  daysRemaining: number | null;
  requiredWeekly: number | null;
  currentWeeklyPace: number | null;
  slipDays: number;
}

export interface SpendFromBucketResult {
  updatedBucket: GoalBucket;
  transaction: Transaction;
  surplus: number;
  overage: number;
  surplusRolledToBucketId?: string;
}

export interface PreSpendSimulationResult {
  amount: number;
  spendableBefore: number;
  spendableAfter: number;
  dailySafeBefore: number;
  dailySafeAfter: number;
  dailySafeDrop: number;
  lifestyleBefore: number;
  lifestyleAfter: number;
  lifestyleDaysLost: number;
  survivalBefore: number;
  survivalAfter: number;
  survivalDaysLost: number;
  categoryPacing: {
    category: string;
    hasCap: boolean;
    cap: number;
    spentBefore: number;
    spentAfter: number;
    pctBefore: number;
    pctAfter: number;
    monthElapsedPct: number;
    breaksPace: boolean;
    breaksCap: boolean;
  } | null;
  topGoalImpact: {
    goalId: string;
    goalName: string;
    slipDays: number;
  } | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const GuardrailsEngine = {
  /**
   * Sums logical reserves held inside liquid spendable wallets (unlinked active goal buckets).
   * Buckets linked to a dedicated non-spendable Savings wallet do not deduct from liquid spendable cash.
   */
  getVirtualBucketsReserved(buckets: GoalBucket[]): number {
    const total = (buckets || [])
      .filter(b => !b.isCompleted && !b.linkedWalletId && b.savedAmount > 0)
      .reduce((sum, b) => sum + b.savedAmount, 0);
    return round2(total);
  },

  /**
   * Computes upcoming fixed bills (provisions + active recurring expense rules) due within `horizonDays`.
   */
  getUpcomingFixedBills(data: AppData, horizonDays: number, now: Date = new Date()): number {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const limitDate = new Date(startOfToday.getTime() + Math.max(1, horizonDays) * MS_PER_DAY);

    let total = 0;

    // 1. Scheduled Provisions
    for (const p of data.provisions || []) {
      if (!p.date) {
        total += p.amount;
        continue;
      }
      const d = new Date(p.date + (p.date.includes('T') ? '' : 'T00:00:00'));
      if (!isNaN(d.getTime()) && d <= limitDate) {
        total += p.amount;
      }
    }

    // 2. Active Recurring Expense Rules within horizon
    for (const r of data.recurringRules || []) {
      if (!r.isActive || r.type !== TransactionType.EXPENSE) continue;
      let nextDue = new Date(r.nextDueDate + (r.nextDueDate.includes('T') ? '' : 'T00:00:00'));
      if (isNaN(nextDue.getTime())) continue;

      let safety = 0;
      while (nextDue <= limitDate && safety < 60) {
        safety++;
        if (nextDue >= startOfToday || r.autoLog !== true) {
          total += r.amount;
        }
        if (r.frequency === 'DAILY') nextDue.setDate(nextDue.getDate() + 1);
        else if (r.frequency === 'WEEKLY') nextDue.setDate(nextDue.getDate() + 7);
        else if (r.frequency === 'MONTHLY') nextDue.setMonth(nextDue.getMonth() + 1);
        else if (r.frequency === 'YEARLY') nextDue.setFullYear(nextDue.getFullYear() + 1);
      }
    }

    return round2(total);
  },

  /**
   * Resolves the denominator horizon (days until next inflow, custom fallback date, or month-end).
   * Guaranteed >= 1 day (never divides by zero or produces Infinity).
   */
  resolveHorizon(
    data: AppData,
    now: Date = new Date()
  ): { horizonDays: number; horizonSource: 'payday' | 'custom' | 'month-end'; horizonLabel: string } {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // 1. Earliest upcoming reliable inflow from active income streams
    const nextInflow = IncomeEngine.getNextProjectedInflow(data.incomeStreams || [], now);
    if (nextInflow && nextInflow.daysAway >= 1) {
      return {
        horizonDays: nextInflow.daysAway,
        horizonSource: 'payday',
        horizonLabel: `${nextInflow.streamName} (${nextInflow.daysAway}d)`
      };
    }

    // 2. User-defined fallback horizon date (e.g., "last until Jan 15")
    if (data.settings?.fallbackHorizonDate) {
      const target = new Date(data.settings.fallbackHorizonDate + 'T00:00:00');
      if (!isNaN(target.getTime())) {
        const diff = Math.round((target.getTime() - startOfToday.getTime()) / MS_PER_DAY);
        if (diff >= 1) {
          return {
            horizonDays: diff,
            horizonSource: 'custom',
            horizonLabel: `Until ${data.settings.fallbackHorizonDate} (${diff}d)`
          };
        }
      }
    }

    // 3. Remaining days in the current calendar month (inclusive of today, min 1)
    const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const remainingInMonth = Math.max(
      1,
      Math.round((lastDayOfMonth.getTime() - startOfToday.getTime()) / MS_PER_DAY) + 1
    );
    return {
      horizonDays: remainingInMonth,
      horizonSource: 'month-end',
      horizonLabel: `End of month (${remainingInMonth}d)`
    };
  },

  /**
   * Calculates Safe-to-Spend Pool, Daily Safe Limit, and Emergency Raid shortfall detection.
   * Formula: Liquid Wallets - Virtual Buckets - Upcoming Fixed Bills
   */
  getSafeToSpend(data: AppData, now: Date = new Date()): SafeToSpendResult {
    const liquidWalletsTotal = LedgerEngine.getSpendableLiquidTotal(data.wallets || [], data.transactions || []);
    const virtualBucketsTotal = GuardrailsEngine.getVirtualBucketsReserved(data.goalBuckets || []);
    const { horizonDays, horizonSource, horizonLabel } = GuardrailsEngine.resolveHorizon(data, now);
    const upcomingBillsTotal = GuardrailsEngine.getUpcomingFixedBills(data, horizonDays, now);

    const spendablePool = round2(liquidWalletsTotal - virtualBucketsTotal - upcomingBillsTotal);
    const dailySafeLimit = spendablePool > 0 ? round2(spendablePool / Math.max(1, horizonDays)) : 0;
    const needsEmergencyRaid = spendablePool < 0 && virtualBucketsTotal > 0;
    const raidShortfall = needsEmergencyRaid ? round2(Math.abs(spendablePool)) : 0;

    return {
      liquidWalletsTotal,
      virtualBucketsTotal,
      upcomingBillsTotal,
      spendablePool,
      horizonDays,
      horizonSource,
      horizonLabel,
      dailySafeLimit,
      needsEmergencyRaid,
      raidShortfall
    };
  },

  /**
   * Dual Runway (Lifestyle vs. Survival) with rolling 30-day actuals & 14-day cold-start blending.
   */
  getDualRunway(data: AppData, now: Date = new Date()): DualRunwayResult {
    const safe = GuardrailsEngine.getSafeToSpend(data, now);
    const spendablePool = Math.max(0, safe.spendablePool);

    const excludedEventIds = new Set(
      (data.events || []).filter(e => e.excludeFromBaseline).map(e => e.id)
    );
    const essentialCategories = new Set(
      (data.categories || []).filter(c => c.isEssential).map(c => c.name.toLowerCase())
    );

    const thirtyDaysAgo = new Date(now.getTime() - 30 * MS_PER_DAY);

    const allBaselineExpenses = (data.transactions || []).filter(
      t =>
        t.type === TransactionType.EXPENSE &&
        !t.isOutlier &&
        t.category !== Category.TRANSFER &&
        t.category !== 'Transfer' &&
        (!t.eventId || !excludedEventIds.has(t.eventId))
    );

    // Determine how many calendar days the user has been tracking (for 14-day cold-start blend)
    let daysTracked = 0;
    if (allBaselineExpenses.length > 0) {
      const earliestMs = Math.min(...allBaselineExpenses.map(t => new Date(t.date).getTime()).filter(isFinite));
      if (isFinite(earliestMs)) {
        daysTracked = Math.max(1, Math.min(30, Math.floor((now.getTime() - earliestMs) / MS_PER_DAY) + 1));
      }
    }

    const rolling30Expenses = allBaselineExpenses.filter(t => {
      const ms = new Date(t.date).getTime();
      return isFinite(ms) && ms >= thirtyDaysAgo.getTime() && ms <= now.getTime();
    });

    const rollingWindowDays = Math.max(1, Math.min(30, daysTracked || 1));
    const rollingLifestyleTotal = Math.max(
      0,
      rolling30Expenses.reduce((sum, t) => sum + LedgerEngine.getNetExpenseContribution(t), 0)
    );
    const rollingEssentialTotal = Math.max(
      0,
      rolling30Expenses
        .filter(t => essentialCategories.has((t.category || '').toLowerCase()))
        .reduce((sum, t) => sum + LedgerEngine.getNetExpenseContribution(t), 0)
    );

    const actualLifestyleDaily = rolling30Expenses.length > 0 ? rollingLifestyleTotal / rollingWindowDays : 0;
    const actualEssentialDaily = rolling30Expenses.length > 0 ? rollingEssentialTotal / rollingWindowDays : 0;

    // 14-day cold-start blending
    const isColdStart = daysTracked < 14;
    const actualWeight = Math.min(1, daysTracked / 14);
    const estimateWeight = 1 - actualWeight;

    const estLifestyle = data.profile?.lifestyleDailyEstimate || data.profile?.dailyGoal || 0;
    const estEssential = data.profile?.essentialDailyEstimate || (estLifestyle > 0 ? estLifestyle * 0.5 : 0);

    let lifestyleDailyBurn = actualLifestyleDaily;
    let essentialDailyBurn = actualEssentialDaily;

    if (isColdStart && (estLifestyle > 0 || estEssential > 0)) {
      lifestyleDailyBurn =
        actualLifestyleDaily > 0
          ? actualLifestyleDaily * actualWeight + estLifestyle * estimateWeight
          : estLifestyle;
      essentialDailyBurn =
        actualEssentialDaily > 0
          ? actualEssentialDaily * actualWeight + estEssential * estimateWeight
          : estEssential;
    }

    // Ensure survival burn never exceeds lifestyle burn
    if (lifestyleDailyBurn > 0 && essentialDailyBurn > lifestyleDailyBurn) {
      essentialDailyBurn = lifestyleDailyBurn;
    }

    const lifestyleDays =
      spendablePool <= 0
        ? 0
        : lifestyleDailyBurn > 0
          ? Math.min(365, Math.floor(spendablePool / lifestyleDailyBurn))
          : 0;

    const survivalDays =
      spendablePool <= 0
        ? 0
        : essentialDailyBurn > 0
          ? Math.min(365, Math.floor(spendablePool / essentialDailyBurn))
          : lifestyleDays;

    return {
      spendablePool,
      lifestyleDays,
      survivalDays,
      lifestyleDailyBurn: round2(lifestyleDailyBurn),
      essentialDailyBurn: round2(essentialDailyBurn),
      isColdStart,
      daysTracked,
      actualWeight: round2(actualWeight)
    };
  },

  /**
   * Dynamic catch-up math for a GoalBucket: required weekly contribution & projected slip days.
   */
  getBucketCatchUp(bucket: GoalBucket, now: Date = new Date()): BucketCatchUpResult {
    const remaining = Math.max(0, round2(bucket.targetAmount - bucket.savedAmount));
    const progressPct =
      bucket.targetAmount > 0
        ? Math.min(100, Math.round((bucket.savedAmount / bucket.targetAmount) * 100))
        : 0;

    if (!bucket.targetDate) {
      return {
        remaining,
        progressPct,
        daysRemaining: null,
        requiredWeekly: null,
        currentWeeklyPace: null,
        slipDays: 0
      };
    }

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(bucket.targetDate + 'T00:00:00');
    const daysRemaining = isNaN(target.getTime())
      ? null
      : Math.round((target.getTime() - startOfToday.getTime()) / MS_PER_DAY);

    if (daysRemaining === null) {
      return { remaining, progressPct, daysRemaining: null, requiredWeekly: null, currentWeeklyPace: null, slipDays: 0 };
    }

    const effectiveWeeksLeft = Math.max(1 / 7, daysRemaining / 7);
    const requiredWeekly = remaining > 0 ? round2(remaining / effectiveWeeksLeft) : 0;

    // Estimate current weekly saving pace from creation date
    const createdMs = new Date(bucket.createdAt).getTime();
    const weeksElapsed = isFinite(createdMs)
      ? Math.max(1, (now.getTime() - createdMs) / (7 * MS_PER_DAY))
      : 1;
    const currentWeeklyPace = bucket.savedAmount > 0 ? round2(bucket.savedAmount / weeksElapsed) : 0;

    let slipDays = 0;
    if (remaining > 0 && currentWeeklyPace > 0 && daysRemaining > 0) {
      const neededDaysAtCurrentPace = Math.ceil((remaining / currentWeeklyPace) * 7);
      slipDays = Math.max(0, neededDaysAtCurrentPace - daysRemaining);
    } else if (remaining > 0 && daysRemaining < 0) {
      slipDays = Math.abs(daysRemaining);
    }

    return {
      remaining,
      progressPct,
      daysRemaining,
      requiredWeekly,
      currentWeeklyPace,
      slipDays
    };
  },

  /**
   * Spend from Bucket (no double-counting):
   * Logs the real-world purchase expense (flagged as outlier by default) AND releases the bucket
   * allocation to 0 so spendable pool is only hit by any over-budget excess (or gains under-budget surplus).
   */
  spendFromBucket(
    bucket: GoalBucket,
    params: {
      actualCost: number;
      walletId: string;
      category?: string;
      note?: string;
      dateIso?: string;
      markOutlier?: boolean;
      rollSurplusToBucketId?: string;
    }
  ): SpendFromBucketResult {
    const nowIso = params.dateIso || new Date().toISOString();
    const cost = Math.max(0, round2(params.actualCost));
    const saved = Math.max(0, round2(bucket.savedAmount));
    const surplus = Math.max(0, round2(saved - cost));
    const overage = Math.max(0, round2(cost - saved));

    const transaction: Transaction = {
      id: `tx_bucket_${crypto.randomUUID()}`,
      amount: cost,
      type: TransactionType.EXPENSE,
      category: params.category || bucket.category || Category.SHOPPING,
      date: nowIso,
      note: params.note?.trim() || `Goal purchase: ${bucket.name}`,
      walletId: params.walletId,
      isOutlier: params.markOutlier !== false,
      updated_at: nowIso
    };

    const updatedBucket: GoalBucket = {
      ...bucket,
      savedAmount: 0,
      isCompleted: true,
      updated_at: nowIso
    };

    return {
      updatedBucket,
      transaction,
      surplus,
      overage,
      surplusRolledToBucketId: surplus > 0 ? params.rollSurplusToBucketId : undefined
    };
  },

  /**
   * Emergency Raid: shrinks a virtual goal bucket to cover negative spendable cash.
   */
  raidBucket(bucket: GoalBucket, raidAmount: number): { updatedBucket: GoalBucket; raidedAmount: number } {
    const actualRaid = round2(Math.min(Math.max(0, bucket.savedAmount), Math.max(0, raidAmount)));
    return {
      updatedBucket: {
        ...bucket,
        savedAmount: round2(bucket.savedAmount - actualRaid),
        updated_at: new Date().toISOString()
      },
      raidedAmount: actualRaid
    };
  },

  /**
   * Pre-Spend Impact Simulator ("Can I Afford This?"):
   * Previews 4 live impacts without saving anything.
   */
  simulatePreSpend(
    data: AppData,
    amount: number,
    category?: string,
    now: Date = new Date()
  ): PreSpendSimulationResult {
    const cleanAmount = Math.max(0, round2(amount));
    const safe = GuardrailsEngine.getSafeToSpend(data, now);
    const runway = GuardrailsEngine.getDualRunway(data, now);

    const spendableBefore = safe.spendablePool;
    const spendableAfter = round2(spendableBefore - cleanAmount);

    const dailySafeBefore = safe.dailySafeLimit;
    const dailySafeAfter = spendableAfter > 0 ? round2(spendableAfter / Math.max(1, safe.horizonDays)) : 0;
    const dailySafeDrop = round2(Math.max(0, dailySafeBefore - dailySafeAfter));

    const poolAfterPos = Math.max(0, spendableAfter);
    const lifestyleAfter =
      poolAfterPos <= 0
        ? 0
        : runway.lifestyleDailyBurn > 0
          ? Math.min(365, Math.floor(poolAfterPos / runway.lifestyleDailyBurn))
          : 0;
    const survivalAfter =
      poolAfterPos <= 0
        ? 0
        : runway.essentialDailyBurn > 0
          ? Math.min(365, Math.floor(poolAfterPos / runway.essentialDailyBurn))
          : lifestyleAfter;

    // 3. Category pacing check (if a category is chosen)
    let categoryPacing: PreSpendSimulationResult['categoryPacing'] = null;
    if (category) {
      const rawCap = data.settings?.budgetLimits?.[category];
      const cap = typeof rawCap === 'number' ? rawCap : rawCap?.limit || 0;
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const monthElapsedPct = Math.round((now.getDate() / daysInMonth) * 100);

      const spentBefore = Math.max(
        0,
        (data.transactions || [])
          .filter(t => t.type === TransactionType.EXPENSE && t.category === category && t.date.startsWith(monthPrefix))
          .reduce((sum, t) => sum + LedgerEngine.getNetExpenseContribution(t), 0)
      );
      const spentAfter = round2(spentBefore + cleanAmount);
      const pctBefore = cap > 0 ? Math.round((spentBefore / cap) * 100) : 0;
      const pctAfter = cap > 0 ? Math.round((spentAfter / cap) * 100) : 0;

      categoryPacing = {
        category,
        hasCap: cap > 0,
        cap,
        spentBefore: round2(spentBefore),
        spentAfter,
        pctBefore,
        pctAfter,
        monthElapsedPct,
        breaksPace: cap > 0 && pctAfter > monthElapsedPct,
        breaksCap: cap > 0 && spentAfter > cap
      };
    }

    // 4. Top priority active goal slip days (if funded from savings instead)
    const activeGoals = (data.goalBuckets || [])
      .filter(b => !b.isCompleted && b.targetAmount > b.savedAmount)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    let topGoalImpact: PreSpendSimulationResult['topGoalImpact'] = null;
    if (activeGoals.length > 0 && cleanAmount > 0) {
      const top = activeGoals[0];
      const catchUp = GuardrailsEngine.getBucketCatchUp(top, now);
      const weeklyRate = catchUp.requiredWeekly && catchUp.requiredWeekly > 0
        ? catchUp.requiredWeekly
        : catchUp.currentWeeklyPace && catchUp.currentWeeklyPace > 0
          ? catchUp.currentWeeklyPace
          : Math.max(1, top.targetAmount / 12);
      const slipDays = Math.max(1, Math.ceil((cleanAmount / weeklyRate) * 7));
      topGoalImpact = {
        goalId: top.id,
        goalName: top.name,
        slipDays
      };
    }

    return {
      amount: cleanAmount,
      spendableBefore,
      spendableAfter,
      dailySafeBefore,
      dailySafeAfter,
      dailySafeDrop,
      lifestyleBefore: runway.lifestyleDays,
      lifestyleAfter,
      lifestyleDaysLost: Math.max(0, runway.lifestyleDays - lifestyleAfter),
      survivalBefore: runway.survivalDays,
      survivalAfter,
      survivalDaysLost: Math.max(0, runway.survivalDays - survivalAfter),
      categoryPacing,
      topGoalImpact
    };
  }
};
