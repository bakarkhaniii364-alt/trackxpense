import { BudgetEvent, Transaction, TransactionType } from '../types';

export type BucketGranularity = 'day' | 'week' | 'month';

export interface TimeBucketPoint {
  key: string;
  label: string;
  spent: number;
  income: number;
  count: number;
}

export interface CategoryHabitStat {
  category: string;
  amount: number;
  count: number;
  avg: number;
  percent: number;
}

export interface SavingsLever {
  id: string;
  kind: 'driver' | 'tradeoff' | 'frequency' | 'micro';
  title: string;
  detail: string;
  annualizedSavings: number;
}

export interface CutSimulationResult {
  cutPercent: number;
  periodSaved: number;
  monthlySaved: number;
  yearlySaved: number;
  extraRunwayDays: number;
}

export interface HabitSavingsAnalysis {
  totalSpent: number;
  txCount: number;
  avgPerTx: number;
  eventCount: number;
  avgPerEvent: number | null;
  categoryBreakdown: CategoryHabitStat[];
  microSpendCount: number;
  microSpendTotal: number;
  levers: SavingsLever[];
  cutSimulation: CutSimulationResult;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Aggregates transactions into clean day, week, or month buckets depending on range length.
 */
export function buildTimeBuckets(
  transactions: Transaction[],
  startDate: Date,
  endDate: Date
): { granularity: BucketGranularity; buckets: TimeBucketPoint[] } {
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 23, 59, 59, 999);
  const diffDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));

  const granularity: BucketGranularity =
    diffDays <= 31 ? 'day' : diffDays <= 120 ? 'week' : 'month';

  const bucketMap = new Map<string, TimeBucketPoint>();

  if (granularity === 'day') {
    const cur = new Date(start);
    while (cur <= end) {
      const key = toIsoDate(cur);
      const label =
        diffDays <= 7
          ? cur.toLocaleDateString('en-US', { weekday: 'short' })
          : cur.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      bucketMap.set(key, { key, label, spent: 0, income: 0, count: 0 });
      cur.setDate(cur.getDate() + 1);
    }

    for (const tx of transactions) {
      const d = new Date(tx.date);
      if (isNaN(d.getTime())) continue;
      const key = toIsoDate(d);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (tx.type === TransactionType.EXPENSE) {
        bucket.spent += tx.amount;
        bucket.count += 1;
      } else if (tx.type === TransactionType.INCOME) {
        bucket.income += tx.amount;
      }
    }
  } else if (granularity === 'week') {
    const cur = new Date(start);
    const weekStarts: Date[] = [];
    while (cur <= end) {
      const key = toIsoDate(cur);
      const label = cur.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      bucketMap.set(key, { key, label, spent: 0, income: 0, count: 0 });
      weekStarts.push(new Date(cur));
      cur.setDate(cur.getDate() + 7);
    }

    for (const tx of transactions) {
      const d = new Date(tx.date);
      if (isNaN(d.getTime()) || d < start || d > end) continue;
      const offsetDays = Math.floor((d.getTime() - start.getTime()) / 86400000);
      const weekIdx = Math.min(weekStarts.length - 1, Math.max(0, Math.floor(offsetDays / 7)));
      const key = toIsoDate(weekStarts[weekIdx]);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (tx.type === TransactionType.EXPENSE) {
        bucket.spent += tx.amount;
        bucket.count += 1;
      } else if (tx.type === TransactionType.INCOME) {
        bucket.income += tx.amount;
      }
    }
  } else {
    const cur = new Date(start.getFullYear(), start.getMonth(), 1);
    const endMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cur <= endMonth) {
      const key = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`;
      const label = cur.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      bucketMap.set(key, { key, label, spent: 0, income: 0, count: 0 });
      cur.setMonth(cur.getMonth() + 1);
    }

    for (const tx of transactions) {
      const d = new Date(tx.date);
      if (isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (tx.type === TransactionType.EXPENSE) {
        bucket.spent += tx.amount;
        bucket.count += 1;
      } else if (tx.type === TransactionType.INCOME) {
        bucket.income += tx.amount;
      }
    }
  }

  return {
    granularity,
    buckets: Array.from(bucketMap.values())
  };
}

/**
 * Computes habit-level stats, per-occurrence averages, concrete money-saving levers,
 * and an interactive cut-back simulation for any filtered expense slice.
 */
export function computeHabitSavingsAnalysis(params: {
  expenses: Transaction[];
  events: BudgetEvent[];
  diffDays: number;
  dailyBurnRate: number;
  currentBalance: number;
  cutPercent: number;
  formatMoney: (val: number, sym: string) => string;
  currencySymbol: string;
}): HabitSavingsAnalysis {
  const {
    expenses,
    diffDays,
    dailyBurnRate,
    currentBalance,
    cutPercent,
    formatMoney,
    currencySymbol
  } = params;

  const safeDays = Math.max(1, diffDays);
  const totalSpent = expenses.reduce((s, t) => s + t.amount, 0);
  const txCount = expenses.length;
  const avgPerTx = txCount > 0 ? totalSpent / txCount : 0;

  const distinctEventIds = new Set(expenses.map(t => t.eventId).filter((id): id is string => Boolean(id)));
  const eventCount = distinctEventIds.size;
  const avgPerEvent = eventCount > 0 ? totalSpent / eventCount : null;

  const catMap: Record<string, { amount: number; count: number }> = {};
  for (const tx of expenses) {
    const cat = tx.category || 'Other';
    if (!catMap[cat]) catMap[cat] = { amount: 0, count: 0 };
    catMap[cat].amount += tx.amount;
    catMap[cat].count += 1;
  }

  const categoryBreakdown: CategoryHabitStat[] = Object.entries(catMap)
    .map(([category, st]) => ({
      category,
      amount: st.amount,
      count: st.count,
      avg: st.count > 0 ? st.amount / st.count : 0,
      percent: totalSpent > 0 ? (st.amount / totalSpent) * 100 : 0
    }))
    .sort((a, b) => b.amount - a.amount);

  const microExpenses = expenses.filter(t => t.amount > 0 && t.amount <= 25);
  const microSpendCount = microExpenses.length;
  const microSpendTotal = microExpenses.reduce((s, t) => s + t.amount, 0);

  const annualFactor = 365 / safeDays;
  const levers: SavingsLever[] = [];

  if (categoryBreakdown.length > 0 && totalSpent > 0) {
    const top = categoryBreakdown[0];
    const trim20Period = top.amount * 0.2;
    const trim20Annual = trim20Period * annualFactor;
    levers.push({
      id: 'top-driver',
      kind: 'driver',
      title: `Top cost driver: ${top.category} (${Math.round(top.percent)}%)`,
      detail: `${top.category} accounts for ${formatMoney(top.amount, currencySymbol)} across ${top.count} ${top.count === 1 ? 'entry' : 'entries'}. Trimming it by 20% saves ${formatMoney(trim20Period, currencySymbol)} in this window (~${formatMoney(trim20Annual, currencySymbol)}/yr).`,
      annualizedSavings: trim20Annual
    });

    if (categoryBreakdown.length >= 2) {
      const second = categoryBreakdown[1];
      const trim30Period = second.amount * 0.3;
      const trim30Annual = trim30Period * annualFactor;
      levers.push({
        id: 'tradeoff',
        kind: 'tradeoff',
        title: `Trade-off: ${top.category} (${Math.round(top.percent)}%) vs ${second.category} (${Math.round(second.percent)}%)`,
        detail: `Cutting ${second.category} by 30% saves ${formatMoney(trim30Period, currencySymbol)} (~${formatMoney(trim30Annual, currencySymbol)}/yr) while keeping your ${top.category} budget untouched.`,
        annualizedSavings: trim30Annual
      });
    }

    const mostFrequent = [...categoryBreakdown].sort((a, b) => b.count - a.count)[0];
    if (mostFrequent && mostFrequent.count >= 2) {
      const skipOneMonthly = mostFrequent.avg * 4;
      const skipOneAnnual = skipOneMonthly * 12;
      levers.push({
        id: 'frequency',
        kind: 'frequency',
        title: `Frequency lever: ${mostFrequent.category} (${mostFrequent.count}x, avg ${formatMoney(mostFrequent.avg, currencySymbol)})`,
        detail: `Skipping just 1 ${mostFrequent.category.toLowerCase()} purchase per week saves ~${formatMoney(skipOneMonthly, currencySymbol)}/month (~${formatMoney(skipOneAnnual, currencySymbol)}/yr).`,
        annualizedSavings: skipOneAnnual
      });
    }

    if (microSpendCount >= 2 && microSpendTotal > 0) {
      const microAnnual = microSpendTotal * annualFactor;
      const microPct = Math.round((microSpendTotal / totalSpent) * 100);
      levers.push({
        id: 'micro-leaks',
        kind: 'micro',
        title: `Small purchases add up: ${microSpendCount} items (${microPct}%)`,
        detail: `${microSpendCount} small expenses totaled ${formatMoney(microSpendTotal, currencySymbol)} (~${formatMoney(microAnnual, currencySymbol)}/yr annualized). Cutting half saves ${formatMoney(microAnnual * 0.5, currencySymbol)}/yr.`,
        annualizedSavings: microAnnual * 0.5
      });
    }
  }

  // Interactive cut-back simulation
  const clampedCut = Math.max(0, Math.min(100, cutPercent));
  const periodSaved = totalSpent * (clampedCut / 100);
  const dailySaved = periodSaved / safeDays;
  const monthlySaved = dailySaved * 30;
  const yearlySaved = dailySaved * 365;

  let extraRunwayDays = 0;
  if (currentBalance > 0 && dailySaved > 0) {
    const baseBurn = dailyBurnRate > 0 ? dailyBurnRate : currentBalance / 90;
    const baseRunway = Math.min(365, Math.floor(currentBalance / baseBurn));
    const newBurn = Math.max(1, baseBurn - dailySaved);
    const newRunway = Math.min(365, Math.floor(currentBalance / newBurn));
    extraRunwayDays = Math.max(0, newRunway - baseRunway);
  }

  return {
    totalSpent,
    txCount,
    avgPerTx,
    eventCount,
    avgPerEvent,
    categoryBreakdown,
    microSpendCount,
    microSpendTotal,
    levers: levers.slice(0, 4),
    cutSimulation: {
      cutPercent: clampedCut,
      periodSaved,
      monthlySaved,
      yearlySaved,
      extraRunwayDays
    }
  };
}
