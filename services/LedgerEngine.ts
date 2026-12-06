import { Category, Transaction, TransactionType, Wallet } from '../types';

export interface WalletBalanceSummary {
  income: number;
  expense: number;
  refunds: number;
  balance: number;
}

export interface TransferBuildInput {
  amount: number;
  receivedAmount: number;
  fromWalletId: string;
  toWalletId: string;
  fromWalletName: string;
  toWalletName: string;
  dateIso: string;
  note?: string;
  fee?: number;
}

export interface SplitSourceLeg {
  walletId: string;
  amount: number;
}

export interface SplitSourceBuildInput {
  sources: SplitSourceLeg[];
  category: string;
  dateIso: string;
  note?: string;
  eventId?: string;
  tags?: string[];
  isPrivate?: boolean;
  isOutlier?: boolean;
  isRefund?: boolean;
}

export const LedgerEngine = {
  /**
   * Returns the signed impact of a transaction on its wallet's balance.
   * - INCOME: +amount
   * - EXPENSE (normal): -amount
   * - EXPENSE (isRefund): +amount (credits wallet while offsetting expense category)
   */
  getWalletBalanceDelta(tx: Transaction): number {
    if (tx.type === TransactionType.INCOME) {
      return tx.amount;
    }
    if (tx.type === TransactionType.EXPENSE) {
      return tx.isRefund ? tx.amount : -tx.amount;
    }
    return 0;
  },

  /**
   * Returns the net expense contribution of a transaction (negative for refunds).
   * Excludes internal transfers.
   */
  getNetExpenseContribution(tx: Transaction): number {
    if (tx.type !== TransactionType.EXPENSE) return 0;
    if (tx.category === Category.TRANSFER || tx.category === 'Transfer') return 0;
    return tx.isRefund ? -tx.amount : tx.amount;
  },

  /**
   * Computes income, net expense (expenses minus refunds), refunds, and exact balance for a wallet.
   */
  getWalletTotals(transactions: Transaction[], walletId: string): WalletBalanceSummary {
    let income = 0;
    let rawExpense = 0;
    let refunds = 0;
    let balance = 0;

    for (const t of transactions) {
      if (t.walletId !== walletId) continue;
      balance += LedgerEngine.getWalletBalanceDelta(t);
      if (t.type === TransactionType.INCOME) {
        income += t.amount;
      } else if (t.type === TransactionType.EXPENSE) {
        if (t.isRefund) {
          refunds += t.amount;
        } else {
          rawExpense += t.amount;
        }
      }
    }

    const expense = Math.max(0, rawExpense - refunds);
    return {
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      refunds: Math.round(refunds * 100) / 100,
      balance: Math.round(balance * 100) / 100
    };
  },

  /**
   * Computes total spendable liquid balance across wallets marked includeInSpendable !== false
   * (excluding GOAL wallets unless explicitly opted in).
   */
  getSpendableLiquidTotal(wallets: Wallet[], transactions: Transaction[]): number {
    const spendableIds = new Set(
      wallets
        .filter(w => (w.includeInSpendable !== undefined ? w.includeInSpendable : w.type !== 'GOAL'))
        .map(w => w.id)
    );
    let total = 0;
    for (const t of transactions) {
      if (!spendableIds.has(t.walletId)) continue;
      total += LedgerEngine.getWalletBalanceDelta(t);
    }
    return Math.round(total * 100) / 100;
  },

  /**
   * Builds a balanced transfer pair (outflow + inflow) and an optional MFS Fees expense
   * when a cash-out or send-money fee is provided.
   */
  buildTransferTransactions(input: TransferBuildInput): Transaction[] {
    const now = new Date().toISOString();
    const cleanNote = (input.note || '').trim();
    const fee = input.fee && input.fee > 0 ? Math.round(input.fee * 100) / 100 : 0;

    const txOut: Transaction = {
      id: `tx_out_${crypto.randomUUID()}`,
      amount: input.amount,
      type: TransactionType.EXPENSE,
      category: Category.TRANSFER,
      date: input.dateIso,
      note: cleanNote ? `Transfer to ${input.toWalletName}: ${cleanNote}` : `Transfer to ${input.toWalletName}`,
      walletId: input.fromWalletId,
      toWalletId: input.toWalletId,
      transferFee: fee > 0 ? fee : undefined,
      updated_at: now
    };

    const txIn: Transaction = {
      id: `tx_in_${crypto.randomUUID()}`,
      amount: input.receivedAmount,
      type: TransactionType.INCOME,
      category: Category.TRANSFER,
      date: input.dateIso,
      note: cleanNote ? `Transfer from ${input.fromWalletName}: ${cleanNote}` : `Transfer from ${input.fromWalletName}`,
      walletId: input.toWalletId,
      updated_at: now
    };

    const result: Transaction[] = [txIn, txOut];

    if (fee > 0) {
      const txFee: Transaction = {
        id: `tx_fee_${crypto.randomUUID()}`,
        amount: fee,
        type: TransactionType.EXPENSE,
        category: Category.MFS_FEES,
        date: input.dateIso,
        note: cleanNote
          ? `MFS fee (${input.fromWalletName} → ${input.toWalletName}): ${cleanNote}`
          : `MFS fee (${input.fromWalletName} → ${input.toWalletName})`,
        walletId: input.fromWalletId,
        updated_at: now
      };
      result.unshift(txFee);
    }

    return result;
  },

  /**
   * Builds linked expense transactions for a single purchase paid across 2+ physical wallets.
   */
  buildSplitSourceTransactions(input: SplitSourceBuildInput): Transaction[] {
    const validLegs = input.sources.filter(s => s.walletId && s.amount > 0);
    if (validLegs.length === 0) return [];

    const splitGroupId = `split_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const total = validLegs.reduce((s, l) => s + l.amount, 0);

    return validLegs.map((leg, idx) => ({
      id: `tx_${crypto.randomUUID()}`,
      amount: Math.round(leg.amount * 100) / 100,
      type: TransactionType.EXPENSE,
      category: input.category,
      date: input.dateIso,
      note: input.note
        ? `${input.note} (Split ${idx + 1}/${validLegs.length} of ${total})`
        : `Split payment (${idx + 1}/${validLegs.length})`,
      walletId: leg.walletId,
      eventId: input.eventId || undefined,
      tags: input.tags && input.tags.length > 0 ? [...input.tags] : undefined,
      isPrivate: input.isPrivate || undefined,
      isOutlier: input.isOutlier || undefined,
      isRefund: input.isRefund || undefined,
      splitGroupId,
      updated_at: now
    }));
  },

  /**
   * Pocket Check: reconciles a wallet's ledger balance against actual cash in hand.
   * Posts a single adjustment to `Unaccounted` without distorting food/transport stats.
   */
  buildPocketCheckTransaction(
    walletId: string,
    currentLedgerBalance: number,
    actualCashInHand: number,
    dateIso: string = new Date().toISOString()
  ): Transaction | null {
    const delta = Math.round((actualCashInHand - currentLedgerBalance) * 100) / 100;
    if (Math.abs(delta) < 0.01) return null;

    const isShortfall = delta < 0;
    return {
      id: `tx_pocket_${crypto.randomUUID()}`,
      amount: Math.abs(delta),
      type: isShortfall ? TransactionType.EXPENSE : TransactionType.INCOME,
      category: Category.UNACCOUNTED,
      date: dateIso,
      note: isShortfall
        ? `Pocket Check: cash drift adjustment (actual ${actualCashInHand})`
        : `Pocket Check: surplus reconciliation (actual ${actualCashInHand})`,
      walletId,
      isOutlier: true,
      updated_at: new Date().toISOString()
    };
  },

  /**
   * Builds a refund/cashback transaction linked to an original expense or category.
   * Stored as an EXPENSE with isRefund: true so it credits the wallet and lowers category spend.
   */
  buildRefundTransaction(
    originalTx: Transaction,
    refundAmount: number,
    dateIso: string = new Date().toISOString(),
    customNote?: string
  ): Transaction | null {
    const cleanAmount = Math.round(refundAmount * 100) / 100;
    if (!isFinite(cleanAmount) || cleanAmount <= 0) return null;

    return {
      id: `tx_refund_${crypto.randomUUID()}`,
      amount: cleanAmount,
      type: TransactionType.EXPENSE,
      category: originalTx.category,
      date: dateIso,
      note: customNote?.trim() || `Refund: ${originalTx.note || originalTx.category}`,
      walletId: originalTx.walletId,
      eventId: originalTx.eventId,
      tags: originalTx.tags ? [...originalTx.tags] : undefined,
      isRefund: true,
      refundOfTransactionId: originalTx.id,
      updated_at: new Date().toISOString()
    };
  }
};
