import { describe, it, expect } from 'vitest';
import { VaultBackupService } from '../vaultBackup';
import { AppData, TransactionType } from '../../types';

const sampleData: AppData = {
  wallets: [
    { id: 'main', name: 'Main Wallet', type: 'STANDARD', currency: '৳' },
    { id: 'tour', name: 'Tour Funds', type: 'GOAL', targetAmount: 10000, currency: '৳' }
  ],
  transactions: [
    {
      id: 'tx_1',
      amount: 1200,
      type: TransactionType.EXPENSE,
      category: 'Dinner',
      date: '2026-12-01T20:00:00Z',
      note: 'Seafood dinner',
      walletId: 'main',
      eventId: 'ev_1'
    }
  ],
  debts: [],
  categories: [],
  currentWalletId: 'main',
  settings: {
    theme: 'amber',
    darkMode: true,
    notificationsEnabled: false,
    expenseReminders: false,
    debtReminders: false,
    privacyMode: false,
    lastOpened: '2026-12-01T00:00:00Z',
    currencySymbol: '৳',
    budgetLimits: {},
    hasOnboarded: true,
    localOnlyMode: true,
    autoDailySnapshots: true,
    customAiBaseUrl: 'http://localhost:11434/v1',
    customAiModel: 'llama3.2'
  },
  profile: { name: 'Sovereign User', monthlyGoal: 15000, dailyGoal: 500 },
  provisions: [],
  lastUsedCategoryMap: {},
  balanceHistory: [],
  templates: [],
  streaks: {},
  recurringRules: [],
  events: [
    {
      id: 'ev_1',
      name: 'Cox Bazar Tour',
      startDate: '2026-12-01',
      budget: 10000,
      excludeFromBaseline: true,
      isActive: true
    }
  ]
};

describe('VaultBackupService (Phase 4 Data Sovereignty)', () => {
  it('encrypts and decrypts a full .txvault archive with AES-GCM-256', async () => {
    const encrypted = await VaultBackupService.serializeEncryptedVault(sampleData, 'my-secret-pass');
    expect(VaultBackupService.isEncryptedVaultFile(encrypted)).toBe(true);
    expect(encrypted).not.toContain('Seafood dinner');
    expect(encrypted).not.toContain('Cox Bazar Tour');

    const restored = await VaultBackupService.parseAndRestore(encrypted, 'my-secret-pass');
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.wasEncrypted).toBe(true);
      expect(restored.appData.transactions).toHaveLength(1);
      expect(restored.appData.transactions[0].eventId).toBe('ev_1');
      expect(restored.appData.events).toHaveLength(1);
      expect(restored.appData.settings.localOnlyMode).toBe(true);
      expect(restored.appData.settings.customAiBaseUrl).toBe('http://localhost:11434/v1');
    }
  });

  it('rejects wrong or missing passphrase on encrypted .txvault files', async () => {
    const encrypted = await VaultBackupService.serializeEncryptedVault(sampleData, 'correct-pass');

    const missingPass = await VaultBackupService.parseAndRestore(encrypted);
    expect(missingPass.ok).toBe(false);
    if (!missingPass.ok) {
      expect(missingPass.needsPassphrase).toBe(true);
    }

    const wrongPass = await VaultBackupService.parseAndRestore(encrypted, 'wrong-pass');
    expect(wrongPass.ok).toBe(false);
    if (!wrongPass.ok) {
      expect(wrongPass.needsPassphrase).toBe(true);
    }
  });

  it('restores versioned plain JSON backups and legacy raw AppData JSON', async () => {
    const plain = VaultBackupService.serializePlainBackup(sampleData);
    expect(VaultBackupService.isEncryptedVaultFile(plain)).toBe(false);

    const resV2 = await VaultBackupService.parseAndRestore(plain);
    expect(resV2.ok).toBe(true);
    if (resV2.ok) {
      expect(resV2.wasEncrypted).toBe(false);
      expect(resV2.appData.wallets).toHaveLength(2);
    }

    const legacyRaw = JSON.stringify(sampleData);
    const resLegacy = await VaultBackupService.parseAndRestore(legacyRaw);
    expect(resLegacy.ok).toBe(true);
  });

  it('rejects malformed or unrecognized files safely', async () => {
    const badJson = await VaultBackupService.parseAndRestore('{not valid json');
    expect(badJson.ok).toBe(false);

    const wrongShape = await VaultBackupService.parseAndRestore(JSON.stringify({ hello: 'world' }));
    expect(wrongShape.ok).toBe(false);
  });
});
