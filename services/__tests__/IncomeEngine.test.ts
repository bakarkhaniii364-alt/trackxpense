import { describe, it, expect } from 'vitest';
import { IncomeEngine } from '../IncomeEngine';
import { Category, IncomeStream, Transaction, TransactionType } from '../../types';

describe('IncomeEngine (Phase 2 Irregular Income & Tuition Milestones)', () => {
  it('logs +1 class sessions and projects payday from actual class cadence', () => {
    let stream: IncomeStream = {
      id: 't1',
      name: 'Class 9 Math Tuition',
      mode: 'milestone',
      expectedAmount: 6000,
      walletId: 'main',
      category: Category.TUITION,
      isPaused: false,
      targetCount: 12,
      completedCount: 4,
      classTimestamps: [
        '2026-11-20T10:00:00Z',
        '2026-11-22T10:00:00Z',
        '2026-11-24T10:00:00Z',
        '2026-11-27T10:00:00Z'
      ],
      createdAt: '2026-11-01T00:00:00Z'
    };

    stream = IncomeEngine.logClassSession(stream, '2026-11-29T10:00:00Z');
    expect(stream.completedCount).toBe(5);
    expect(stream.classTimestamps).toHaveLength(5);

    const rate = IncomeEngine.getAverageClassesPerWeek(stream);
    expect(rate).not.toBeNull();
    expect(rate!).toBeGreaterThan(2.5);

    const proj = IncomeEngine.projectNextPayday(stream, new Date('2026-12-04T06:00:00Z'));
    expect(proj).not.toBeNull();
    expect(proj!.daysAway).toBeGreaterThan(0);
    expect(proj!.confidence).toBe('high');
  });

  it('pauses stream so it does not distort predicted payday', () => {
    const paused: IncomeStream = {
      id: 't2',
      name: 'Exam Break Tuition',
      mode: 'milestone',
      expectedAmount: 5000,
      walletId: 'main',
      category: Category.TUITION,
      isPaused: true,
      targetCount: 12,
      completedCount: 10,
      createdAt: '2026-11-01T00:00:00Z'
    };
    expect(IncomeEngine.projectNextPayday(paused)).toBeNull();
  });

  it('handles partial payouts and extra class rollover (14/12 -> 2/12 + pending remainder)', () => {
    const stream: IncomeStream = {
      id: 't3',
      name: 'Physics Tuition',
      mode: 'milestone',
      expectedAmount: 8000,
      walletId: 'bkash',
      category: Category.TUITION,
      isPaused: false,
      targetCount: 12,
      completedCount: 14,
      pendingAmount: 0,
      createdAt: '2026-10-01T00:00:00Z'
    };

    const { updatedStream, transaction } = IncomeEngine.collectMilestonePayout(stream, 6000, {
      rolloverExtraClasses: true
    });

    expect(updatedStream.completedCount).toBe(2);
    expect(updatedStream.pendingAmount).toBe(2000);
    expect(transaction).not.toBeNull();
    expect(transaction!.amount).toBe(6000);
    expect(transaction!.type).toBe(TransactionType.INCOME);
    expect(transaction!.incomeStreamId).toBe('t3');
  });

  it('closes and prorates a mid-cycle tuition cleanly', () => {
    const stream: IncomeStream = {
      id: 't4',
      name: 'Ended Tuition',
      mode: 'milestone',
      expectedAmount: 6000,
      walletId: 'cash',
      category: Category.TUITION,
      isPaused: false,
      targetCount: 12,
      completedCount: 5,
      createdAt: '2026-11-01T00:00:00Z'
    };

    const { updatedStream, transaction } = IncomeEngine.closeAndProrateStream(stream, 2500);
    expect(updatedStream.isArchived).toBe(true);
    expect(updatedStream.pendingAmount).toBe(0);
    expect(transaction?.amount).toBe(2500);
    expect(IncomeEngine.projectNextPayday(updatedStream)).toBeNull();
  });

  it('tracks freelance project stages and computes net profit after linked expenses', () => {
    const project: IncomeStream = {
      id: 'p1',
      name: 'Logo & Brand Kit',
      mode: 'project',
      expectedAmount: 10000,
      walletId: 'bkash',
      category: Category.GIG,
      isPaused: false,
      stages: [
        { id: 's1', label: '50% Advance', amount: 5000, isPaid: false },
        { id: 's2', label: '50% Delivery', amount: 5000, isPaid: false }
      ],
      createdAt: '2026-12-01T00:00:00Z'
    };

    const { updatedStream, transaction } = IncomeEngine.collectProjectStage(project, 's1');
    expect(transaction?.amount).toBe(5000);
    expect(updatedStream.stages?.[0].isPaid).toBe(true);

    const linkedTxs: Transaction[] = [
      transaction!,
      {
        id: 'exp1',
        amount: 800,
        type: TransactionType.EXPENSE,
        category: Category.SHOPPING,
        date: '2026-12-02T10:00:00Z',
        note: 'Stock assets',
        walletId: 'bkash',
        incomeStreamId: 'p1'
      }
    ];

    const profit = IncomeEngine.getProjectNetProfit(updatedStream, linkedTxs);
    expect(profit.grossPaid).toBe(5000);
    expect(profit.linkedExpenses).toBe(800);
    expect(profit.netProfit).toBe(4200);
  });

  it('finds earliest upcoming inflow across active calendar and milestone streams', () => {
    const streams: IncomeStream[] = [
      {
        id: 'cal1',
        name: 'Family Allowance',
        mode: 'calendar',
        cadence: 'MONTHLY',
        nextPayday: '2026-12-10',
        expectedAmount: 10000,
        walletId: 'main',
        category: Category.SALARY,
        isPaused: false,
        createdAt: '2026-11-01T00:00:00Z'
      },
      {
        id: 'm1',
        name: 'Ready Tuition',
        mode: 'milestone',
        targetCount: 12,
        completedCount: 12,
        expectedAmount: 6000,
        walletId: 'main',
        category: Category.TUITION,
        isPaused: false,
        createdAt: '2026-11-01T00:00:00Z'
      }
    ];

    const next = IncomeEngine.getNextProjectedInflow(streams, new Date('2026-12-04T06:00:00Z'));
    expect(next?.streamId).toBe('m1');
    expect(next?.daysAway).toBe(0);
  });
});
