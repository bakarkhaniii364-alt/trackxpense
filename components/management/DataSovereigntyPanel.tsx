import React, { useState, useEffect, useRef } from 'react';
import {
  LockKey,
  UploadSimple,
  DownloadSimple,
  ClockCounterClockwise,
  HardDrives,
  Trash,
  ArrowCounterClockwise,
  Check,
  WarningCircle,
  Cpu,
  CloudSlash,
  ArrowsClockwise
} from '@phosphor-icons/react';
import { saveAs } from 'file-saver';
import { AppData, SyncStatus } from '../../types';
import { VaultBackupService, LocalSnapshotMeta } from '../../services/vaultBackup';
import { syncEngine } from '../../services/SyncEngine';
import { AuditLogger } from '../../services/auditLog';
import { Haptics } from '../../services/haptics';
import { Button, GlassInput, ToggleSwitch } from '../shared/CommonUI';

interface DataSovereigntyPanelProps {
  data: AppData;
  updateData: (d: Partial<AppData>) => void;
}

export const DataSovereigntyPanel: React.FC<DataSovereigntyPanelProps> = ({ data, updateData }) => {
  // Encrypted export state
  const [showExportBox, setShowExportBox] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportConfirm, setExportConfirm] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // Encrypted / plain import state
  const vaultFileRef = useRef<HTMLInputElement>(null);
  const [pendingRawFile, setPendingRawFile] = useState<{ name: string; content: string } | null>(null);
  const [importPassphrase, setImportPassphrase] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  // Feedback message
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Local snapshots
  const [snapshots, setSnapshots] = useState<LocalSnapshotMeta[]>([]);
  const [isCreatingSnap, setIsCreatingSnap] = useState(false);

  // Sync status
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isSyncing: false,
    lastSyncedAt: null,
    pendingCount: 0,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true
  });

  const refreshSnapshots = async () => {
    const list = await VaultBackupService.listLocalSnapshots();
    setSnapshots(list);
  };

  useEffect(() => {
    refreshSnapshots();
    syncEngine.setStatusListener(setSyncStatus);
  }, []);

  const showNotice = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback(prev => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const handleEncryptedExport = async () => {
    if (exportPassphrase.trim().length < 4) {
      showNotice('error', 'Passphrase must be at least 4 characters.');
      return;
    }
    if (exportPassphrase !== exportConfirm) {
      showNotice('error', 'Passphrases do not match.');
      return;
    }
    setIsExporting(true);
    try {
      const payload = await VaultBackupService.serializeEncryptedVault(data, exportPassphrase);
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const stamp = new Date().toISOString().split('T')[0];
      saveAs(blob, `trackxpense_vault_${stamp}.txvault`);
      AuditLogger.log('EXPORT_DATA', 'vault', 'Exported AES-GCM-256 encrypted .txvault backup');
      updateData({ settings: { ...data.settings, lastBackupAt: new Date().toISOString() } });
      setExportPassphrase('');
      setExportConfirm('');
      setShowExportBox(false);
      showNotice('success', 'Encrypted .txvault backup downloaded.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not encrypt vault backup.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleVaultFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    try {
      const rawText = await file.text();
      if (VaultBackupService.isEncryptedVaultFile(rawText)) {
        setPendingRawFile({ name: file.name, content: rawText });
        setImportPassphrase('');
        return;
      }
      await executeRestore(rawText);
    } catch {
      showNotice('error', 'Could not read the selected backup file.');
    }
  };

  const executeRestore = async (rawText: string, passphrase?: string) => {
    setIsImporting(true);
    try {
      const result = await VaultBackupService.parseAndRestore(rawText, passphrase);
      if (!result.ok) {
        showNotice('error', result.error);
        return;
      }

      // Safety net: snapshot current state before overwriting
      await VaultBackupService.createLocalSnapshot(data, 'pre-restore');
      updateData(result.appData);
      AuditLogger.log('IMPORT_DATA', 'vault', `Restored ${result.wasEncrypted ? 'encrypted .txvault' : 'JSON'} backup`);
      setPendingRawFile(null);
      setImportPassphrase('');
      await refreshSnapshots();
      showNotice(
        'success',
        `Restored ${result.appData.transactions.length} transactions, ${result.appData.wallets.length} wallets, and ${result.appData.events.length} events.`
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setIsCreatingSnap(true);
    Haptics.light();
    try {
      await VaultBackupService.createLocalSnapshot(data, 'manual');
      await refreshSnapshots();
      showNotice('success', 'Local snapshot saved on this device.');
    } finally {
      setIsCreatingSnap(false);
    }
  };

  const handleRestoreSnapshot = async (id: string) => {
    const snapData = await VaultBackupService.getLocalSnapshotData(id);
    if (!snapData) {
      showNotice('error', 'Snapshot data could not be loaded.');
      return;
    }
    await VaultBackupService.createLocalSnapshot(data, 'pre-restore');
    updateData(snapData);
    await refreshSnapshots();
    showNotice('success', 'Restored state from local snapshot (a pre-restore snapshot was saved).');
  };

  const handleDownloadSnapshot = async (id: string, createdAt: string) => {
    const snapData = await VaultBackupService.getLocalSnapshotData(id);
    if (!snapData) return;
    const json = VaultBackupService.serializePlainBackup(snapData);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    saveAs(blob, `trackxpense_snapshot_${createdAt.split('T')[0]}.json`);
  };

  const handleDeleteSnapshot = async (id: string) => {
    await VaultBackupService.deleteLocalSnapshot(id);
    await refreshSnapshots();
  };

  const localOnly = Boolean(data.settings?.localOnlyMode);
  const autoDaily = data.settings?.autoDailySnapshots !== false;

  return (
    <div className="space-y-3 pt-1">
      {feedback && (
        <div
          className={`rounded-[8px] border px-3.5 py-2.5 text-[12.5px] flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-[var(--status-success-fg)]/30 bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
              : 'border-[var(--status-error-fg)]/30 bg-[var(--status-error-bg)] text-[var(--status-error-fg)]'
          }`}
        >
          {feedback.type === 'success' ? (
            <Check size={15} strokeWidth={1.5} className="shrink-0" />
          ) : (
            <WarningCircle size={15} strokeWidth={1.5} className="shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* 1. Encrypted Vault Export & Restore (.txvault) */}
      <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:px-5 sm:py-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <LockKey size={15} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Encrypted Vault Backup (.txvault)
              </span>
            </div>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              AES-GCM-256 encrypted full-state archive (wallets, transactions, events, debts, budgets, and rules).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<DownloadSimple size={14} strokeWidth={1.5} />}
              onClick={() => setShowExportBox(!showExportBox)}
            >
              Export Vault
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<UploadSimple size={14} strokeWidth={1.5} />}
              onClick={() => vaultFileRef.current?.click()}
            >
              Restore Vault
            </Button>
            <input
              ref={vaultFileRef}
              type="file"
              accept=".txvault,.json"
              onChange={handleVaultFileSelect}
              className="hidden"
            />
          </div>
        </div>

        {/* Inline Passphrase Export Form */}
        {showExportBox && (
          <div className="pt-3 border-t border-[var(--border-default)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <GlassInput
                type="password"
                placeholder="Vault passphrase (min 4 chars)"
                value={exportPassphrase}
                onChange={e => setExportPassphrase(e.target.value)}
              />
              <GlassInput
                type="password"
                placeholder="Confirm passphrase"
                value={exportConfirm}
                onChange={e => setExportConfirm(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-[var(--text-muted)]">
                Zero-knowledge: your passphrase never leaves this device.
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowExportBox(false);
                    setExportPassphrase('');
                    setExportConfirm('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isExporting || exportPassphrase.trim().length < 4}
                  onClick={handleEncryptedExport}
                >
                  {isExporting ? 'Encrypting...' : 'Download .txvault'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Passphrase Unlock Form for Encrypted Import */}
        {pendingRawFile && (
          <div className="pt-3 border-t border-[var(--border-default)] space-y-2.5">
            <div className="text-[12.5px] text-[var(--text-primary)] font-medium">
              Unlock encrypted backup: <span className="font-mono text-[var(--text-secondary)]">{pendingRawFile.name}</span>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1">
                <GlassInput
                  type="password"
                  placeholder="Enter vault passphrase to decrypt..."
                  value={importPassphrase}
                  onChange={e => setImportPassphrase(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && importPassphrase.trim()) {
                      executeRestore(pendingRawFile.content, importPassphrase);
                    }
                  }}
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPendingRawFile(null);
                    setImportPassphrase('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isImporting || !importPassphrase.trim()}
                  onClick={() => executeRestore(pendingRawFile.content, importPassphrase)}
                >
                  {isImporting ? 'Decrypting...' : 'Unlock & Restore'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Local-Only Sovereign Mode & Sync Visibility */}
      <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:px-5 sm:py-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <CloudSlash size={15} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Local-Only Sovereign Mode
              </span>
            </div>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              Keep 100% of your financial ledger on this device. Disables all cloud sync pushes and background pulls.
            </p>
          </div>
          <ToggleSwitch
            checked={localOnly}
            onChange={(checked) => {
              updateData({ settings: { ...data.settings, localOnlyMode: checked } });
              showNotice(
                'success',
                checked ? 'Local-only mode enabled — cloud sync paused.' : 'Cloud sync re-enabled.'
              );
            }}
            ariaLabel="Local-Only Sovereign Mode"
          />
        </div>

        <div className="pt-2.5 border-t border-[var(--border-default)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <span
                className={`w-2 h-2 rounded-full ${
                  localOnly
                    ? 'bg-[var(--status-warning-fg)]'
                    : syncStatus.isOnline
                      ? 'bg-[var(--status-success-fg)]'
                      : 'bg-[var(--status-error-fg)]'
                }`}
              />
              {localOnly ? 'Local-only active' : syncStatus.isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="font-mono text-[var(--text-muted)]">
              Pending queue: {syncStatus.pendingCount}
            </span>
            {syncStatus.lastSyncedAt && !localOnly && (
              <span className="font-mono text-[var(--text-muted)]">
                Last sync: {new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          {!localOnly && syncStatus.pendingCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              leftIcon={<ArrowsClockwise size={12} strokeWidth={1.5} />}
              onClick={() => syncEngine.flush()}
            >
              Flush queue
            </Button>
          )}
        </div>
      </div>

      {/* 3. Automated Local Snapshots (7-day ring buffer) */}
      <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:px-5 sm:py-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <HardDrives size={15} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Automated Local Snapshots
              </span>
            </div>
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              Maintains up to 7 rotating on-device snapshots in IndexedDB for instant rollback.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <ToggleSwitch
              checked={autoDaily}
              onChange={(checked) =>
                updateData({ settings: { ...data.settings, autoDailySnapshots: checked } })
              }
              ariaLabel="Automated daily snapshots"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isCreatingSnap}
              leftIcon={<ClockCounterClockwise size={14} strokeWidth={1.5} />}
              onClick={handleCreateSnapshot}
            >
              {isCreatingSnap ? 'Saving...' : 'Snapshot now'}
            </Button>
          </div>
        </div>

        {snapshots.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-default)] divide-y divide-[var(--border-default)]">
            {snapshots.map(snap => (
              <div key={snap.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12.5px]">
                    <span className="font-mono text-[var(--text-primary)]">
                      {new Date(snap.createdAt).toLocaleString()}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] px-1.5 py-0.5 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-subtle)]">
                      {snap.reason === 'auto-daily'
                        ? 'Daily auto'
                        : snap.reason === 'pre-restore'
                          ? 'Pre-restore'
                          : 'Manual'}
                    </span>
                  </div>
                  <div className="text-[11.5px] font-mono text-[var(--text-muted)] mt-0.5">
                    {snap.txCount} tx · {snap.walletCount} wallets · {snap.eventCount} events
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    leftIcon={<ArrowCounterClockwise size={12} strokeWidth={1.5} />}
                    onClick={() => handleRestoreSnapshot(snap.id)}
                  >
                    Restore
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title="Download snapshot JSON"
                    onClick={() => handleDownloadSnapshot(snap.id, snap.createdAt)}
                  >
                    <DownloadSimple size={14} strokeWidth={1.5} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title="Delete snapshot"
                    onClick={() => handleDeleteSnapshot(snap.id)}
                    className="text-[var(--text-muted)] hover:text-[var(--status-error-fg)]"
                  >
                    <Trash size={14} strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface LocalAiEndpointCardProps {
  data: AppData;
  updateData: (d: Partial<AppData>) => void;
}

export const LocalAiEndpointCard: React.FC<LocalAiEndpointCardProps> = ({ data, updateData }) => {
  const [baseUrl, setBaseUrl] = useState(data.settings?.customAiBaseUrl || '');
  const [model, setModel] = useState(data.settings?.customAiModel || '');
  const [apiKey, setApiKey] = useState(data.settings?.customAiApiKey || '');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setBaseUrl(data.settings?.customAiBaseUrl || '');
    setModel(data.settings?.customAiModel || '');
    setApiKey(data.settings?.customAiApiKey || '');
  }, [data.settings?.customAiBaseUrl, data.settings?.customAiModel, data.settings?.customAiApiKey]);

  const handleSave = () => {
    updateData({
      settings: {
        ...data.settings,
        customAiBaseUrl: baseUrl.trim(),
        customAiModel: model.trim(),
        customAiApiKey: apiKey.trim()
      }
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  const handleClear = () => {
    setBaseUrl('');
    setModel('');
    setApiKey('');
    updateData({
      settings: {
        ...data.settings,
        customAiBaseUrl: '',
        customAiModel: '',
        customAiApiKey: ''
      }
    });
  };

  return (
    <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:px-5 sm:py-4 space-y-3">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <Cpu size={15} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
          <span className="text-[13px] font-medium text-[var(--text-primary)]">
            Local / Custom AI Endpoint (Ollama, LM Studio, OpenAI-compatible)
          </span>
        </div>
        <p className="text-[12.5px] text-[var(--text-secondary)]">
          Route RabbAi &amp; natural-language expense parsing to your own local server so prompts never leave your machine.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label className="text-[12px] font-medium text-[var(--text-secondary)]">Base URL</label>
          <GlassInput
            type="url"
            placeholder="http://localhost:11434/v1"
            value={baseUrl}
            onChange={e => setBaseUrl(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-[12px] font-medium text-[var(--text-secondary)]">Model name</label>
          <GlassInput
            type="text"
            placeholder="llama3.2 or qwen2.5:7b"
            value={model}
            onChange={e => setModel(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[12px] font-medium text-[var(--text-secondary)]">
          API Key <span className="text-[var(--text-muted)] font-normal">(optional for local Ollama)</span>
        </label>
        <GlassInput
          type="password"
          placeholder="Optional Bearer token..."
          value={apiKey}
          onChange={e => setApiKey(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[11.5px] text-[var(--text-muted)]">
          {savedNotice
            ? 'Endpoint saved.'
            : baseUrl.trim()
              ? `Routing AI to ${baseUrl.trim()}`
              : 'Leave empty to use default managed / BYOK routing.'}
        </span>
        <div className="flex items-center gap-2">
          {(baseUrl || model || apiKey) && (
            <Button type="button" variant="outline" size="sm" onClick={handleClear}>
              Clear
            </Button>
          )}
          <Button type="button" variant="primary" size="sm" onClick={handleSave}>
            Save endpoint
          </Button>
        </div>
      </div>
    </div>
  );
};
