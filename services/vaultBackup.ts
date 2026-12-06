import { AppData } from '../types';
import { PrivacyShield } from './crypto';

export interface PlainBackupEnvelope {
  format: 'trackxpense-backup';
  version: 2;
  encrypted: false;
  exportedAt: string;
  appData: AppData;
}

export interface EncryptedVaultEnvelope {
  format: 'trackxpense-vault';
  version: 2;
  encrypted: true;
  algorithm: 'AES-GCM-256-PBKDF2';
  exportedAt: string;
  ciphertext: string;
}

export interface LocalSnapshot {
  id: string;
  createdAt: string;
  reason: 'auto-daily' | 'manual' | 'pre-restore';
  txCount: number;
  walletCount: number;
  eventCount: number;
  data: AppData;
}

export type LocalSnapshotMeta = Omit<LocalSnapshot, 'data'>;

export interface RestoreResult {
  ok: true;
  appData: AppData;
  wasEncrypted: boolean;
  exportedAt?: string;
}

export interface RestoreError {
  ok: false;
  needsPassphrase?: boolean;
  error: string;
}

const SNAPSHOT_DB_NAME = 'TrackXpenseVaultSnapshots';
const SNAPSHOT_DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const MAX_SNAPSHOTS = 7;

const openSnapshotDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SNAPSHOT_DB_NAME, SNAPSHOT_DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
      }
    };
  });
};

function validateAppDataShape(candidate: any): candidate is AppData {
  if (!candidate || typeof candidate !== 'object') return false;
  if (!Array.isArray(candidate.wallets) || !Array.isArray(candidate.transactions)) return false;
  return true;
}

function normalizeRestoredData(raw: any): AppData {
  return {
    wallets: Array.isArray(raw.wallets) ? raw.wallets : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    debts: Array.isArray(raw.debts) ? raw.debts : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    currentWalletId: raw.currentWalletId || raw.wallets?.[0]?.id || 'main',
    settings: raw.settings || {},
    profile: raw.profile || { name: 'User', monthlyGoal: 5000, dailyGoal: 0 },
    provisions: Array.isArray(raw.provisions) ? raw.provisions : [],
    lastUsedCategoryMap: raw.lastUsedCategoryMap || {},
    balanceHistory: Array.isArray(raw.balanceHistory) ? raw.balanceHistory : [],
    templates: Array.isArray(raw.templates) ? raw.templates : [],
    streaks: raw.streaks || {},
    recurringRules: Array.isArray(raw.recurringRules) ? raw.recurringRules : [],
    events: Array.isArray(raw.events) ? raw.events : [],
    incomeStreams: Array.isArray(raw.incomeStreams) ? raw.incomeStreams : [],
    goalBuckets: Array.isArray(raw.goalBuckets) ? raw.goalBuckets : [],
    deletedTransactions: Array.isArray(raw.deletedTransactions) ? raw.deletedTransactions : []
  };
}

export const VaultBackupService = {
  /**
   * Serializes full AppData into a versioned plain JSON backup envelope.
   */
  serializePlainBackup(data: AppData): string {
    const envelope: PlainBackupEnvelope = {
      format: 'trackxpense-backup',
      version: 2,
      encrypted: false,
      exportedAt: new Date().toISOString(),
      appData: data
    };
    return JSON.stringify(envelope, null, 2);
  },

  /**
   * Encrypts full AppData using AES-GCM-256 + PBKDF2 into a portable .txvault envelope.
   */
  async serializeEncryptedVault(data: AppData, passphrase: string): Promise<string> {
    const cleanPass = passphrase.trim();
    if (cleanPass.length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    const plaintext = JSON.stringify(data);
    const ciphertext = await PrivacyShield.encrypt(plaintext, cleanPass);
    if (!ciphertext.startsWith('PWS2:')) {
      throw new Error('Encryption failed in this environment.');
    }
    const envelope: EncryptedVaultEnvelope = {
      format: 'trackxpense-vault',
      version: 2,
      encrypted: true,
      algorithm: 'AES-GCM-256-PBKDF2',
      exportedAt: new Date().toISOString(),
      ciphertext
    };
    return JSON.stringify(envelope, null, 2);
  },

  /**
   * Inspects whether a raw backup file string requires a passphrase to decrypt.
   */
  isEncryptedVaultFile(rawText: string): boolean {
    try {
      const parsed = JSON.parse(rawText);
      return Boolean(parsed && parsed.format === 'trackxpense-vault' && parsed.encrypted === true);
    } catch {
      return false;
    }
  },

  /**
   * Parses and validates either an encrypted .txvault, a v2 plain backup, or a legacy raw AppData JSON.
   */
  async parseAndRestore(rawText: string, passphrase?: string): Promise<RestoreResult | RestoreError> {
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'Invalid file format. Expected a valid .txvault or .json backup.' };
    }

    // 1. Encrypted .txvault format
    if (parsed && parsed.format === 'trackxpense-vault' && parsed.encrypted === true) {
      if (!passphrase || !passphrase.trim()) {
        return { ok: false, needsPassphrase: true, error: 'Passphrase required to unlock this encrypted vault.' };
      }
      const decrypted = await PrivacyShield.decrypt(parsed.ciphertext, passphrase.trim());
      if (!decrypted || decrypted === parsed.ciphertext) {
        return { ok: false, needsPassphrase: true, error: 'Incorrect passphrase or corrupted vault file.' };
      }
      try {
        const inner = JSON.parse(decrypted);
        if (!validateAppDataShape(inner)) {
          return { ok: false, error: 'Decrypted vault does not contain valid TrackXpense data.' };
        }
        return {
          ok: true,
          appData: normalizeRestoredData(inner),
          wasEncrypted: true,
          exportedAt: parsed.exportedAt
        };
      } catch {
        return { ok: false, needsPassphrase: true, error: 'Incorrect passphrase or corrupted vault payload.' };
      }
    }

    // 2. Versioned plain JSON backup
    if (parsed && parsed.format === 'trackxpense-backup' && parsed.appData) {
      if (!validateAppDataShape(parsed.appData)) {
        return { ok: false, error: 'Backup file is missing required wallets or transactions data.' };
      }
      return {
        ok: true,
        appData: normalizeRestoredData(parsed.appData),
        wasEncrypted: false,
        exportedAt: parsed.exportedAt
      };
    }

    // 3. Legacy raw AppData JSON
    if (validateAppDataShape(parsed)) {
      return {
        ok: true,
        appData: normalizeRestoredData(parsed),
        wasEncrypted: false
      };
    }

    return { ok: false, error: 'Unrecognized backup structure. Please select a TrackXpense backup file.' };
  },

  /**
   * Creates a local snapshot in IndexedDB and rotates to keep the latest MAX_SNAPSHOTS entries.
   */
  async createLocalSnapshot(
    data: AppData,
    reason: 'auto-daily' | 'manual' | 'pre-restore' = 'manual'
  ): Promise<LocalSnapshotMeta | null> {
    try {
      const db = await openSnapshotDB();
      const snapshot: LocalSnapshot = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        reason,
        txCount: (data.transactions || []).length,
        walletCount: (data.wallets || []).length,
        eventCount: (data.events || []).length,
        data: JSON.parse(JSON.stringify(data))
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).put(snapshot);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      // Prune oldest snapshots beyond MAX_SNAPSHOTS
      const all = await this.listLocalSnapshots();
      if (all.length > MAX_SNAPSHOTS) {
        const toDelete = all.slice(MAX_SNAPSHOTS);
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
          const store = tx.objectStore(SNAPSHOT_STORE);
          toDelete.forEach(s => store.delete(s.id));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }

      const { data: _ignored, ...meta } = snapshot;
      return meta;
    } catch (err) {
      console.warn('Local snapshot failed:', err);
      return null;
    }
  },

  /**
   * Automatically creates at most one daily local snapshot when data exists.
   */
  async ensureDailySnapshot(data: AppData): Promise<void> {
    if (!data || ((data.transactions || []).length === 0 && (data.events || []).length === 0)) {
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const existing = await this.listLocalSnapshots();
    const hasTodayAuto = existing.some(
      s => s.reason === 'auto-daily' && s.createdAt.startsWith(today)
    );
    if (!hasTodayAuto) {
      await this.createLocalSnapshot(data, 'auto-daily');
    }
  },

  /**
   * Lists stored local snapshot metadata, newest first.
   */
  async listLocalSnapshots(): Promise<LocalSnapshotMeta[]> {
    try {
      const db = await openSnapshotDB();
      return await new Promise<LocalSnapshotMeta[]>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE).getAll();
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const items: LocalSnapshot[] = req.result || [];
          items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          resolve(
            items.map(({ data: _data, ...meta }) => meta)
          );
        };
      });
    } catch {
      return [];
    }
  },

  /**
   * Fetches full AppData for a stored local snapshot.
   */
  async getLocalSnapshotData(id: string): Promise<AppData | null> {
    try {
      const db = await openSnapshotDB();
      return await new Promise<AppData | null>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(SNAPSHOT_STORE).get(id);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const snap: LocalSnapshot | undefined = req.result;
          resolve(snap?.data ? normalizeRestoredData(snap.data) : null);
        };
      });
    } catch {
      return null;
    }
  },

  /**
   * Deletes a stored local snapshot by ID.
   */
  async deleteLocalSnapshot(id: string): Promise<void> {
    try {
      const db = await openSnapshotDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      console.warn('Delete snapshot failed:', err);
    }
  }
};
