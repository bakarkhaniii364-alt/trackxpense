import { describe, it, expect } from 'vitest';
import { parseQuickLogInput } from '../quickLogParser';
import { AppData, TransactionType } from '../../types';

const mockData = {
  wallets: [{ id: 'main', name: 'Main Wallet', currency: '৳', type: 'STANDARD' }],
  currentWalletId: 'main',
  categories: [
    { id: 'c1', name: 'Tuition', type: TransactionType.INCOME, color: '#22c55e' },
    { id: 'c2', name: 'Lunch', type: TransactionType.EXPENSE, color: '#f59e0b' },
    { id: 'c3', name: 'Snacks', type: TransactionType.EXPENSE, color: '#ef4444' },
    { id: 'c4', name: 'Transportation', type: TransactionType.EXPENSE, color: '#3b82f6' },
    { id: 'c5', name: 'Dinner', type: TransactionType.EXPENSE, color: '#8b5cf6' }
  ],
  transactions: [],
  debts: [],
  events: [],
  settings: { currencySymbol: '৳', enableAiParsing: true }
} as unknown as AppData;

describe('parseQuickLogInput (+, -, tk, k/m shorthand)', () => {
  it('parses + sign as INCOME even without income keywords', () => {
    const res = parseQuickLogInput('+500 mom', mockData);
    expect(res?.items).toHaveLength(1);
    expect(res?.items[0].amount).toBe(500);
    expect(res?.items[0].type).toBe(TransactionType.INCOME);
    expect(res?.items[0].description).toBe('Mom');
  });

  it('parses +18k tuition as 18000 INCOME under Tuition', () => {
    const res = parseQuickLogInput('+18k tuition', mockData);
    expect(res?.items[0].amount).toBe(18000);
    expect(res?.items[0].type).toBe(TransactionType.INCOME);
    expect(res?.items[0].category).toBe('Tuition');
    expect(res?.items[0].description).toBe('Tuition');
  });

  it('parses attached tk suffix like 500tk lunch and 100tk. tea', () => {
    const res1 = parseQuickLogInput('500tk lunch', mockData);
    expect(res1?.items[0].amount).toBe(500);
    expect(res1?.items[0].type).toBe(TransactionType.EXPENSE);
    expect(res1?.items[0].category).toBe('Lunch');
    expect(res1?.items[0].description).toBe('Lunch');

    const res2 = parseQuickLogInput('100tk. tea', mockData);
    expect(res2?.items[0].amount).toBe(100);
    expect(res2?.items[0].category).toBe('Snacks');
    expect(res2?.items[0].description).toBe('Tea');
  });

  it('parses tk prefix like tk250 rickshaw and tk 80 bus', () => {
    const res1 = parseQuickLogInput('tk250 rickshaw', mockData);
    expect(res1?.items[0].amount).toBe(250);
    expect(res1?.items[0].category).toBe('Transportation');
    expect(res1?.items[0].description).toBe('Rickshaw');

    const res2 = parseQuickLogInput('tk 80 bus', mockData);
    expect(res2?.items[0].amount).toBe(80);
    expect(res2?.items[0].category).toBe('Transportation');
  });

  it('parses +500tk and -120tk with mixed multi-item logging', () => {
    const res = parseQuickLogInput('+500tk bonus, -120tk coffee', mockData);
    expect(res?.items).toHaveLength(2);
    expect(res?.items[0]).toMatchObject({ amount: 500, type: TransactionType.INCOME, description: 'Bonus' });
    expect(res?.items[1]).toMatchObject({ amount: 120, type: TransactionType.EXPENSE, category: 'Snacks', description: 'Coffee' });
  });

  it('still splits multi-item expenses joined with " + "', () => {
    const res = parseQuickLogInput('dinner 450 + uber 180', mockData);
    expect(res?.items).toHaveLength(2);
    expect(res?.items[0]).toMatchObject({ amount: 450, type: TransactionType.EXPENSE, category: 'Dinner' });
    expect(res?.items[1]).toMatchObject({ amount: 180, type: TransactionType.EXPENSE, category: 'Transportation' });
  });
});
