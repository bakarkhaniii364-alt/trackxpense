import { IncomeStream, Transaction, TransactionType } from '../types';

export interface ProjectedPayday {
  streamId: string;
  streamName: string;
  date: Date;
  dateIso: string;
  daysAway: number;
  expectedAmount: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface PayoutResult {
  updatedStream: IncomeStream;
  transaction: Transaction | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toDateOnlyIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const IncomeEngine = {
  /**
   * Increments a milestone (tuition) stream by +1 class and records the timestamp.
   */
  logClassSession(stream: IncomeStream, timestampIso: string = new Date().toISOString()): IncomeStream {
    const nextCount = (stream.completedCount || 0) + 1;
    const timestamps = [...(stream.classTimestamps || []), timestampIso];
    return {
      ...stream,
      completedCount: nextCount,
      classTimestamps: timestamps,
      updated_at: timestampIso
    };
  },

  /**
   * Computes rolling average classes per week from actual logged timestamps.
   * Returns null if fewer than 2 class logs exist.
   */
  getAverageClassesPerWeek(stream: IncomeStream): number | null {
    const logs = (stream.classTimestamps || [])
      .map(ts => new Date(ts).getTime())
      .filter(t => isFinite(t))
      .sort((a, b) => a - b);

    if (logs.length < 2) return null;

    const recent = logs.slice(-24);
    const spanDays = Math.max(1, (recent[recent.length - 1] - recent[0]) / MS_PER_DAY);
    const spanWeeks = Math.max(spanDays / 7, 1 / 7);
    // Use (N - 1) intervals over spanWeeks for an unbiased rate
    const rate = (recent.length - 1) / spanWeeks;
    return Math.round(Math.max(0.5, Math.min(14, rate)) * 100) / 100;
  },

  /**
   * Projects the next payday for a single active (non-paused, non-archived) income stream.
   */
  projectNextPayday(stream: IncomeStream, now: Date = new Date()): ProjectedPayday | null {
    if (stream.isPaused || stream.isArchived) return null;

    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (stream.mode === 'calendar') {
      let targetDate: Date | null = null;
      if (stream.nextPayday) {
        const parsed = new Date(stream.nextPayday + 'T00:00:00');
        if (!isNaN(parsed.getTime())) {
          targetDate = parsed;
        }
      }
      if (!targetDate && stream.paydayOfMonth) {
        const day = Math.max(1, Math.min(28, stream.paydayOfMonth));
        const candidate = new Date(now.getFullYear(), now.getMonth(), day);
        if (candidate < startOfToday) {
          candidate.setMonth(candidate.getMonth() + 1);
        }
        targetDate = candidate;
      }
      if (!targetDate) return null;

      // Advance past dates according to cadence
      while (targetDate < startOfToday) {
        if (stream.cadence === 'WEEKLY') {
          targetDate = new Date(targetDate.getTime() + 7 * MS_PER_DAY);
        } else {
          targetDate = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, targetDate.getDate());
        }
      }

      const daysAway = Math.max(0, Math.round((targetDate.getTime() - startOfToday.getTime()) / MS_PER_DAY));
      return {
        streamId: stream.id,
        streamName: stream.name,
        date: targetDate,
        dateIso: toDateOnlyIso(targetDate),
        daysAway,
        expectedAmount: stream.expectedAmount,
        confidence: 'high'
      };
    }

    if (stream.mode === 'milestone') {
      const target = Math.max(1, stream.targetCount || 12);
      const completed = Math.max(0, stream.completedCount || 0);
      const remaining = Math.max(0, target - completed);

      if (remaining === 0) {
        return {
          streamId: stream.id,
          streamName: stream.name,
          date: startOfToday,
          dateIso: toDateOnlyIso(startOfToday),
          daysAway: 0,
          expectedAmount: stream.expectedAmount + (stream.pendingAmount || 0),
          confidence: 'high'
        };
      }

      const ratePerWeek = IncomeEngine.getAverageClassesPerWeek(stream);
      const effectiveRate = ratePerWeek ?? 3; // Default 3 classes/week until >=2 timestamps logged
      const daysAway = Math.max(1, Math.ceil((remaining / effectiveRate) * 7));
      const projectedDate = new Date(startOfToday.getTime() + daysAway * MS_PER_DAY);

      return {
        streamId: stream.id,
        streamName: stream.name,
        date: projectedDate,
        dateIso: toDateOnlyIso(projectedDate),
        daysAway,
        expectedAmount: stream.expectedAmount + (stream.pendingAmount || 0),
        confidence: ratePerWeek !== null ? ((stream.classTimestamps?.length || 0) >= 4 ? 'high' : 'medium') : 'low'
      };
    }

    return null;
  },

  /**
   * Collects a full or partial payout for a milestone (tuition) stream.
   * Supports carrying unpaid remainders in `pendingAmount` and rolling extra classes forward (e.g. 14/12 -> 2/12).
   */
  collectMilestonePayout(
    stream: IncomeStream,
    paidAmount: number,
    options?: {
      rolloverExtraClasses?: boolean;
      dateIso?: string;
      note?: string;
      walletId?: string;
    }
  ): PayoutResult {
    const nowIso = options?.dateIso || new Date().toISOString();
    const cleanPaid = Math.max(0, Math.round(paidAmount * 100) / 100);
    const target = Math.max(1, stream.targetCount || 12);
    const completed = Math.max(0, stream.completedCount || 0);
    const totalDue = stream.expectedAmount + (stream.pendingAmount || 0);
    const remainingPending = Math.max(0, Math.round((totalDue - cleanPaid) * 100) / 100);

    const rollover = options?.rolloverExtraClasses !== false;
    const nextCompleted = rollover && completed > target ? completed - target : 0;

    const updatedStream: IncomeStream = {
      ...stream,
      completedCount: nextCompleted,
      pendingAmount: remainingPending,
      updated_at: nowIso
    };

    const transaction: Transaction | null =
      cleanPaid > 0
        ? {
            id: `tx_inc_${crypto.randomUUID()}`,
            amount: cleanPaid,
            type: TransactionType.INCOME,
            category: stream.category || 'Tuition',
            date: nowIso,
            note:
              options?.note?.trim() ||
              `${stream.name} payout (${completed}/${target} classes${remainingPending > 0 ? `, ${remainingPending} pending` : ''})`,
            walletId: options?.walletId || stream.walletId,
            incomeStreamId: stream.id,
            updated_at: nowIso
          }
        : null;

    return { updatedStream, transaction };
  },

  /**
   * Collects a scheduled calendar income payout and advances `nextPayday` to the next cycle.
   */
  collectCalendarPayout(
    stream: IncomeStream,
    paidAmount: number,
    dateIso: string = new Date().toISOString(),
    walletId?: string
  ): PayoutResult {
    const cleanPaid = Math.max(0, Math.round(paidAmount * 100) / 100);
    const base = stream.nextPayday ? new Date(stream.nextPayday + 'T00:00:00') : new Date(dateIso);
    const next = new Date(base.getTime());
    if (stream.cadence === 'WEEKLY') {
      next.setDate(next.getDate() + 7);
    } else {
      next.setMonth(next.getMonth() + 1);
    }

    const updatedStream: IncomeStream = {
      ...stream,
      nextPayday: toDateOnlyIso(next),
      updated_at: dateIso
    };

    const transaction: Transaction | null =
      cleanPaid > 0
        ? {
            id: `tx_inc_${crypto.randomUUID()}`,
            amount: cleanPaid,
            type: TransactionType.INCOME,
            category: stream.category || 'Salary',
            date: dateIso,
            note: `${stream.name} (${stream.cadence === 'WEEKLY' ? 'weekly' : 'monthly'} inflow)`,
            walletId: walletId || stream.walletId,
            incomeStreamId: stream.id,
            updated_at: dateIso
          }
        : null;

    return { updatedStream, transaction };
  },

  /**
   * Mid-cycle termination: settles an ended tuition at any class count for whatever partial amount was paid
   * and archives the stream.
   */
  closeAndProrateStream(
    stream: IncomeStream,
    settledAmount: number,
    dateIso: string = new Date().toISOString(),
    walletId?: string
  ): PayoutResult {
    const cleanAmount = Math.max(0, Math.round(settledAmount * 100) / 100);
    const target = Math.max(1, stream.targetCount || 12);
    const completed = Math.max(0, stream.completedCount || 0);

    const updatedStream: IncomeStream = {
      ...stream,
      isArchived: true,
      isPaused: false,
      pendingAmount: 0,
      updated_at: dateIso
    };

    const transaction: Transaction | null =
      cleanAmount > 0
        ? {
            id: `tx_inc_${crypto.randomUUID()}`,
            amount: cleanAmount,
            type: TransactionType.INCOME,
            category: stream.category || 'Tuition',
            date: dateIso,
            note: `${stream.name} — final prorated settlement (${completed}/${target} classes)`,
            walletId: walletId || stream.walletId,
            incomeStreamId: stream.id,
            updated_at: dateIso
          }
        : null;

    return { updatedStream, transaction };
  },

  /**
   * Marks a freelance project stage (e.g., 50% Advance / 50% Delivery) as paid and logs the income transaction.
   */
  collectProjectStage(
    stream: IncomeStream,
    stageId: string,
    dateIso: string = new Date().toISOString(),
    walletId?: string
  ): PayoutResult {
    const stages = stream.stages || [];
    const targetStage = stages.find(s => s.id === stageId);
    if (!targetStage || targetStage.isPaid) {
      return { updatedStream: stream, transaction: null };
    }

    const txId = `tx_proj_${crypto.randomUUID()}`;
    const transaction: Transaction = {
      id: txId,
      amount: Math.round(targetStage.amount * 100) / 100,
      type: TransactionType.INCOME,
      category: stream.category || 'Gig',
      date: dateIso,
      note: `${stream.name} — ${targetStage.label}`,
      walletId: walletId || stream.walletId,
      incomeStreamId: stream.id,
      updated_at: dateIso
    };

    const updatedStages = stages.map(s =>
      s.id === stageId ? { ...s, isPaid: true, paidAt: dateIso, transactionId: txId } : s
    );

    const updatedStream: IncomeStream = {
      ...stream,
      stages: updatedStages,
      updated_at: dateIso
    };

    return { updatedStream, transaction };
  },

  /**
   * Computes gross paid revenue, linked project expenses, and net profit for a project stream.
   */
  getProjectNetProfit(stream: IncomeStream, transactions: Transaction[]): {
    grossPaid: number;
    expectedTotal: number;
    linkedExpenses: number;
    netProfit: number;
  } {
    const stages = stream.stages || [];
    const grossPaid = stages.filter(s => s.isPaid).reduce((sum, s) => sum + s.amount, 0);
    const expectedTotal = stages.length > 0
      ? stages.reduce((sum, s) => sum + s.amount, 0)
      : stream.expectedAmount;

    const linkedExpenses = (transactions || [])
      .filter(t => t.incomeStreamId === stream.id && t.type === TransactionType.EXPENSE && !t.isRefund)
      .reduce((sum, t) => sum + t.amount, 0);

    return {
      grossPaid: Math.round(grossPaid * 100) / 100,
      expectedTotal: Math.round(expectedTotal * 100) / 100,
      linkedExpenses: Math.round(linkedExpenses * 100) / 100,
      netProfit: Math.round((grossPaid - linkedExpenses) * 100) / 100
    };
  },

  /**
   * Returns the earliest upcoming projected inflow across all active streams.
   */
  getNextProjectedInflow(streams: IncomeStream[], now: Date = new Date()): ProjectedPayday | null {
    const candidates = (streams || [])
      .map(s => IncomeEngine.projectNextPayday(s, now))
      .filter((p): p is ProjectedPayday => p !== null);

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.daysAway - b.daysAway);
    return candidates[0];
  }
};
