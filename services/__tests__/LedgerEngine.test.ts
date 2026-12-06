import { describe, it, expect } from 'vitest';
import { LedgerEngine } from '../LedgerEngine';
import { Category, Transaction, TransactionType, Wallet } from '../../types';

describe('LedgerEngine (Phase 1 Core)', () => {
  it('computes wallet totals correctly with refunds crediting balance and reducing net expense', () => {
    const txs: Transaction[] = [
      { id: '1', amount: 5000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01T10:00:00Z', walletId: 'w1' },
      { id: '2', amount: 600, type: TransactionType.EXPENSE, category: Category.FOOD_DELIVERY, date: '2026-12-02T10:00:00Z', walletId: 'w1' },
      { id: '3', amount: 200, type: TransactionType.EXPENSE, category: Category.FOOD_DELIVERY, date: '2026-12-02T11:00:00Z', walletId: 'w1', isRefund: true }
    ];

    const summary = LedgerEngine.getWalletTotals(txs, 'w1');
    expect(summary.income).toBe(5000);
    expect(summary.refunds).toBe(200);
    expect(summary.expense).toBe(400);
    expect(summary.balance).toBe(4600);
  });

  it('builds transfer pair plus MFS Fees expense when fee > 0', () => {
    const txs = LedgerEngine.buildTransferTransactions({
      amount: 2000,
      receivedAmount: 2000,
      fromWalletId: 'bkash',
      toWalletId: 'cash',
      fromWalletName: 'bKash',
      toWalletName: 'Cash',
      dateIso: '2026-12-04T06:00:00Z',
      note: 'Cash out',
      fee: 37
    });

    expect(txs).toHaveLength(3);
    const feeTx = txs.find(t => t.category === Category.MFS_FEES);
    expect(feeTx).toBeDefined();
    expect(feeTx?.amount).toBe(37);
    expect(feeTx?.walletId).toBe('bkash');
    expect(feeTx?.type).toBe(TransactionType.EXPENSE);

    const bkashBal = LedgerEngine.getWalletTotals(txs, 'bkash').balance;
    const cashBal = LedgerEngine.getWalletTotals(txs, 'cash').balance;
    expect(bkashBal).toBe(-2037);
    expect(cashBal).toBe(2000);
  });

  it('builds linked split-source transactions across multiple wallets', () => {
    const txs = LedgerEngine.buildSplitSourceTransactions({
      sources: [
        { walletId: 'bkash', amount: 1200 },
        { walletId: 'cash', amount: 800 }
      ],
      category: Category.DINNER,
      dateIso: '2026-12-04T19:00:00Z',
      note: 'Restaurant dinner',
      tags: ['social']
    });

    expect(txs).toHaveLength(2);
    expect(txs[0].splitGroupId).toBeTruthy();
    expect(txs[0].splitGroupId).toBe(txs[1].splitGroupId);
    expect(txs[0].walletId).toBe('bkash');
    expect(txs[0].amount).toBe(1200);
    expect(txs[1].walletId).toBe('cash');
    expect(txs[1].amount).toBe(800);
  });

  it('reconciles cash drift via Pocket Check into Unaccounted category', () => {
    const shortTx = LedgerEngine.buildPocketCheckTransaction('cash', 1000, 840);
    expect(shortTx).not.toBeNull();
    expect(shortTx?.type).toBe(TransactionType.EXPENSE);
    expect(shortTx?.category).toBe(Category.UNACCOUNTED);
    expect(shortTx?.amount).toBe(160);
    expect(shortTx?.isOutlier).toBe(true);

    const surplusTx = LedgerEngine.buildPocketCheckTransaction('cash', 1000, 1120);
    expect(surplusTx?.type).toBe(TransactionType.INCOME);
    expect(surplusTx?.category).toBe(Category.UNACCOUNTED);
    expect(surplusTx?.amount).toBe(120);

    expect(LedgerEngine.buildPocketCheckTransaction('cash', 1000, 1000)).toBeNull();
  });

  it('respects wallet includeInSpendable when computing spendable liquid total', () => {
    const wallets: Wallet[] = [
      { id: 'cash', name: 'Cash', type: 'STANDARD', includeInSpendable: true },
      { id: 'savings', name: 'Savings', type: 'STANDARD', includeInSpendable: false },
      { id: 'goal', name: 'Phone', type: 'GOAL' }
    ];
    const txs: Transaction[] = [
      { id: '1', amount: 3000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01', walletId: 'cash' },
      { id: '2', amount: 10000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01', walletId: 'savings' },
      { id: '3', amount: 5000, type: TransactionType.INCOME, category: Category.SALARY, date: '2026-12-01', walletId: 'goal' }
    ];

    expect(LedgerEngine.getSpendableLiquidTotal(wallets, txs)).toBe(3000);
  });
});
