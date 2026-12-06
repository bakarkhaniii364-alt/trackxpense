import { AppData, BudgetConfig, Category, GoalBucket, MonthEndPolicy, Transaction, TransactionType } from '../types';
import { LedgerEngine } from './LedgerEngine';

export interface CategoryPacingRow {
  category: string;
  baseCap: number;
  rolloverAmount: number;
  effectiveCap: number;
  spent: number;
  unspent: number;
  pctSpent: number;
  monthElapsedPct: number;
  status: 'on-track' | 'ahead' | 'exceeded';
  policy: MonthEndPolicy;
  sweepTargetBucketId?: string;
}

export interface MonthEndCloseResult {
  monthKey: string;
  updatedBudgetLimits: Record<string, BudgetConfig>;
  updatedGoalBuckets: GoalBucket[];
  actions: Array<{
    category: string;
    policy: MonthEndPolicy;
    unspent: number;
    targetBucketName?: string;
  }>;
  totalSwept: number;
  totalRolledOver: number;
}

export interface EventMoMPoint {
  monthKey: string;
  label: string;
  instanceCount: number;
  totalSpent: number;
  avgCostPerInstance: number;
}

export interface RollingBaselinePoint {
  monthKey: string;
  label: string;
  spent: number;
  rolling3MoAvg: number;
}

export interface RollingBaselineResult {
  points: RollingBaselinePoint[];
  currentMonthSpent: number;
  currentBaselineAvg: number;
  driftPct: number | null;
}

export type TimeBlockKey = 'morning' | 'afternoon' | 'evening' | 'late-night';

export interface TriggerHeatmapCell {
  dayType: 'weekday' | 'weekend';
  block: TimeBlockKey;
  label: string;
  amount: number;
  count: number;
  intensity: number; // 0..1 normalized against max cell
}

export interface TriggerHeatmapResult {
  cells: TriggerHeatmapCell[];
  weekdayTotal: number;
  weekendTotal: number;
  topLeak: TriggerHeatmapCell | null;
  totalNonEssential: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function toMonthLabel(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', { month: 'short' });
}

function getTimeBlock(hour: number): { block: TimeBlockKey; label: string } {
  if (hour >= 5 && hour < 11) return { block: 'morning', label: 'Morning (5–11)' };
  if (hour >= 11 && hour < 17) return { block: 'afternoon', label: 'Afternoon (11–17)' };
  if (hour >= 17 && hour < 23) return { block: 'evening', label: 'Evening (17–23)' };
  return { block: 'late-night', label: 'Late Night (23–5)' };
}

export const PacingAndHabitsEngine = {
  /**
   * Computes category pacing (% of cap spent vs % of month elapsed) for all monthly-capped categories.
   */
  computeCategoryPacing(
    data: AppData,
    now: Date = new Date(),
    includeOutliers: boolean = false
  ): CategoryPacingRow[] {
    const limits = data.settings?.budgetLimits || {};
    const monthKey = toMonthKey(now);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const monthElapsedPct = Math.round((now.getDate() / Math.max(1, daysInMonth)) * 100);

    const excludedEventIds = new Set(
      (data.events || []).filter(e => e.excludeFromBaseline).map(e => e.id)
    );

    const monthTxs = (data.transactions || []).filter(t => {
      if (t.type !== TransactionType.EXPENSE) return false;
      if (t.category === Category.TRANSFER || t.category === 'Transfer') return false;
      if (!t.date.startsWith(monthKey)) return false;
      if (!includeOutliers && (t.isOutlier || (t.eventId && excludedEventIds.has(t.eventId)))) return false;
      return true;
    });

    const rows: CategoryPacingRow[] = [];

    for (const [category, rawConfig] of Object.entries(limits)) {
      const cfg: BudgetConfig =
        typeof rawConfig === 'number'
          ? { limit: rawConfig, period: 'MONTHLY', monthEndPolicy: 'reset' }
          : rawConfig;

      if (!cfg || cfg.limit <= 0 || cfg.period !== 'MONTHLY') continue;

      const rolloverAmount = Math.max(0, cfg.rolloverAmount || 0);
      const effectiveCap = round2(cfg.limit + rolloverAmount);
      const spent = round2(
        Math.max(
          0,
          monthTxs
            .filter(t => t.category === category)
            .reduce((sum, t) => sum + LedgerEngine.getNetExpenseContribution(t), 0)
        )
      );
      const unspent = round2(Math.max(0, effectiveCap - spent));
      const pctSpent = effectiveCap > 0 ? Math.round((spent / effectiveCap) * 100) : 0;

      const status: CategoryPacingRow['status'] =
        spent > effectiveCap
          ? 'exceeded'
          : pctSpent > monthElapsedPct + 5
            ? 'ahead'
            : 'on-track';

      rows.push({
        category,
        baseCap: cfg.limit,
        rolloverAmount,
        effectiveCap,
        spent,
        unspent,
        pctSpent,
        monthElapsedPct,
        status,
        policy: cfg.monthEndPolicy || 'reset',
        sweepTargetBucketId: cfg.sweepTargetBucketId
      });
    }

    return rows.sort((a, b) => b.pctSpent - a.pctSpent);
  },

  /**
   * Executes month-end policy (`reset`, `rollover`, or `sweep`) for all monthly-capped categories.
   */
  runMonthEndClose(data: AppData, monthKey: string): MonthEndCloseResult {
    const [yStr, mStr] = monthKey.split('-');
    const year = parseInt(yStr, 10) || new Date().getFullYear();
    const month = (parseInt(mStr, 10) || 1) - 1;
    const endOfMonth = new Date(year, month + 1, 0);

    const pacingRows = PacingAndHabitsEngine.computeCategoryPacing(data, endOfMonth, true);
    const updatedBudgetLimits: Record<string, BudgetConfig> = { ...(data.settings?.budgetLimits || {}) };
    let updatedGoalBuckets: GoalBucket[] = [...(data.goalBuckets || [])];
    const actions: MonthEndCloseResult['actions'] = [];

    let totalSwept = 0;
    let totalRolledOver = 0;

    // Fallback sweep target: highest priority active bucket
    const defaultSweepBucket = [...updatedGoalBuckets]
      .filter(b => !b.isCompleted)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))[0];

    const nowIso = new Date().toISOString();

    for (const row of pacingRows) {
      const existing = updatedBudgetLimits[row.category];
      const baseCfg: BudgetConfig =
        typeof existing === 'number'
          ? { limit: existing, period: 'MONTHLY', monthEndPolicy: 'reset' }
          : { ...existing };

      if (row.policy === 'rollover') {
        updatedBudgetLimits[row.category] = {
          ...baseCfg,
          rolloverAmount: row.unspent
        };
        totalRolledOver = round2(totalRolledOver + row.unspent);
        actions.push({ category: row.category, policy: 'rollover', unspent: row.unspent });
      } else if (row.policy === 'sweep') {
        const targetId = row.sweepTargetBucketId || defaultSweepBucket?.id;
        const targetBucket = updatedGoalBuckets.find(b => b.id === targetId && !b.isCompleted);

        if (targetBucket && row.unspent > 0) {
          updatedGoalBuckets = updatedGoalBuckets.map(b =>
            b.id === targetBucket.id
              ? { ...b, savedAmount: round2(b.savedAmount + row.unspent), updated_at: nowIso }
              : b
          );
          totalSwept = round2(totalSwept + row.unspent);
          actions.push({
            category: row.category,
            policy: 'sweep',
            unspent: row.unspent,
            targetBucketName: targetBucket.name
          });
        } else {
          actions.push({ category: row.category, policy: 'sweep', unspent: 0 });
        }

        updatedBudgetLimits[row.category] = {
          ...baseCfg,
          rolloverAmount: 0
        };
      } else {
        updatedBudgetLimits[row.category] = {
          ...baseCfg,
          rolloverAmount: 0
        };
        actions.push({ category: row.category, policy: 'reset', unspent: row.unspent });
      }
    }

    return {
      monthKey,
      updatedBudgetLimits,
      updatedGoalBuckets,
      actions,
      totalSwept,
      totalRolledOver
    };
  },

  /**
   * Month-over-Month Event Frequency vs. Intensity (number of instances vs avg cost per instance).
   */
  computeEventFrequencyVsIntensity(
    data: AppData,
    eventCategoryFilter: string = 'ALL',
    monthsCount: number = 6,
    now: Date = new Date()
  ): EventMoMPoint[] {
    const count = Math.max(2, Math.min(12, monthsCount));
    const events = (data.events || []).filter(
      ev => eventCategoryFilter === 'ALL' || (ev.category || 'Other') === eventCategoryFilter
    );
    const eventById = new Map(events.map(e => [e.id, e]));

    const points: EventMoMPoint[] = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mKey = toMonthKey(d);

      // Events whose startDate falls in this month
      const monthEventIds = new Set<string>();
      for (const ev of events) {
        if (ev.startDate && ev.startDate.startsWith(mKey)) {
          monthEventIds.add(ev.id);
        }
      }

      // Also include events with transactions in this month
      let totalSpent = 0;
      for (const tx of data.transactions || []) {
        if (tx.type !== TransactionType.EXPENSE || !tx.eventId) continue;
        if (!eventById.has(tx.eventId)) continue;
        if (tx.date.startsWith(mKey)) {
          monthEventIds.add(tx.eventId);
          totalSpent += LedgerEngine.getNetExpenseContribution(tx);
        }
      }

      const cleanSpent = round2(Math.max(0, totalSpent));
      const instanceCount = monthEventIds.size;
      const avgCostPerInstance = instanceCount > 0 ? round2(cleanSpent / instanceCount) : 0;

      points.push({
        monthKey: mKey,
        label: toMonthLabel(d.getFullYear(), d.getMonth()),
        instanceCount,
        totalSpent: cleanSpent,
        avgCostPerInstance
      });
    }

    return points;
  },

  /**
   * Computes a 3-month rolling spending baseline over the last N months to smooth out exam/term spikes.
   */
  computeThreeMonthRollingBaseline(
    data: AppData,
    includeOutliers: boolean = false,
    monthsCount: number = 6,
    now: Date = new Date()
  ): RollingBaselineResult {
    const count = Math.max(3, Math.min(12, monthsCount));
    const excludedEventIds = new Set(
      (data.events || []).filter(e => e.excludeFromBaseline).map(e => e.id)
    );

    const monthlyTotals: Array<{ monthKey: string; label: string; spent: number }> = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mKey = toMonthKey(d);
      const spent = (data.transactions || [])
        .filter(t => {
          if (t.type !== TransactionType.EXPENSE) return false;
          if (t.category === Category.TRANSFER || t.category === 'Transfer') return false;
          if (!t.date.startsWith(mKey)) return false;
          if (!includeOutliers && (t.isOutlier || (t.eventId && excludedEventIds.has(t.eventId)))) return false;
          return true;
        })
        .reduce((sum, t) => sum + LedgerEngine.getNetExpenseContribution(t), 0);

      monthlyTotals.push({
        monthKey: mKey,
        label: toMonthLabel(d.getFullYear(), d.getMonth()),
        spent: round2(Math.max(0, spent))
      });
    }

    const points: RollingBaselinePoint[] = monthlyTotals.map((m, idx) => {
      const windowSlice = monthlyTotals.slice(Math.max(0, idx - 2), idx + 1);
      const avg = windowSlice.reduce((s, x) => s + x.spent, 0) / windowSlice.length;
      return {
        ...m,
        rolling3MoAvg: round2(avg)
      };
    });

    const latest = points[points.length - 1];
    const priorBaseline = points.length >= 2 ? points[points.length - 2].rolling3MoAvg : latest?.rolling3MoAvg || 0;
    const driftPct =
      priorBaseline > 0 && latest
        ? Math.round(((latest.spent - priorBaseline) / priorBaseline) * 100)
        : null;

    return {
      points,
      currentMonthSpent: latest?.spent || 0,
      currentBaselineAvg: latest?.rolling3MoAvg || 0,
      driftPct
    };
  },

  /**
   * Weekday vs. Weekend & Time-of-Day Trigger Heatmap for non-essential spending.
   */
  computeTimeTriggerHeatmap(
    data: AppData,
    includeOutliers: boolean = false,
    transactionsOverride?: Transaction[]
  ): TriggerHeatmapResult {
    const essentialCategories = new Set(
      (data.categories || []).filter(c => c.isEssential).map(c => c.name.toLowerCase())
    );
    const excludedEventIds = new Set(
      (data.events || []).filter(e => e.excludeFromBaseline).map(e => e.id)
    );

    const blocks: Array<{ block: TimeBlockKey; label: string }> = [
      { block: 'morning', label: 'Morning (5–11)' },
      { block: 'afternoon', label: 'Afternoon (11–17)' },
      { block: 'evening', label: 'Evening (17–23)' },
      { block: 'late-night', label: 'Late Night (23–5)' }
    ];

    const grid = new Map<string, TriggerHeatmapCell>();
    for (const dayType of ['weekday', 'weekend'] as const) {
      for (const b of blocks) {
        grid.set(`${dayType}:${b.block}`, {
          dayType,
          block: b.block,
          label: b.label,
          amount: 0,
          count: 0,
          intensity: 0
        });
      }
    }

    const source = transactionsOverride || data.transactions || [];
    let weekdayTotal = 0;
    let weekendTotal = 0;

    for (const tx of source) {
      if (tx.type !== TransactionType.EXPENSE || tx.isRefund) continue;
      if (tx.category === Category.TRANSFER || tx.category === 'Transfer') continue;
      if (essentialCategories.has((tx.category || '').toLowerCase())) continue;
      if (!includeOutliers && (tx.isOutlier || (tx.eventId && excludedEventIds.has(tx.eventId)))) continue;

      const d = new Date(tx.date);
      if (isNaN(d.getTime())) continue;

      const dow = d.getDay(); // 0=Sun, 5=Fri, 6=Sat -> treat Sat & Sun as weekend
      const dayType: 'weekday' | 'weekend' = dow === 0 || dow === 6 ? 'weekend' : 'weekday';
      const { block } = getTimeBlock(d.getHours());

      const cell = grid.get(`${dayType}:${block}`);
      if (!cell) continue;
      cell.amount = round2(cell.amount + tx.amount);
      cell.count += 1;
      if (dayType === 'weekday') weekdayTotal = round2(weekdayTotal + tx.amount);
      else weekendTotal = round2(weekendTotal + tx.amount);
    }

    const cells = Array.from(grid.values());
    const maxAmount = Math.max(0, ...cells.map(c => c.amount));
    for (const cell of cells) {
      cell.intensity = maxAmount > 0 ? round2(cell.amount / maxAmount) : 0;
    }

    const sortedByAmount = [...cells].sort((a, b) => b.amount - a.amount);
    const topLeak = sortedByAmount[0] && sortedByAmount[0].amount > 0 ? sortedByAmount[0] : null;

    return {
      cells,
      weekdayTotal,
      weekendTotal,
      topLeak,
      totalNonEssential: round2(weekdayTotal + weekendTotal)
    };
  }
};
