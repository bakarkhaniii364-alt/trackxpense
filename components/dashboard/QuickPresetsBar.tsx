import React, { useMemo, useState } from 'react';
import { Plus, Lightning, X, DownloadSimple } from '@phosphor-icons/react';
import { saveAs } from 'file-saver';
import { AppData, Category, Transaction, TransactionTemplate, TransactionType } from '../../types';
import { VaultBackupService } from '../../services/vaultBackup';
import { Haptics } from '../../services/haptics';
import { Modal } from '../shared/Modal';
import { GlassSelect } from '../shared/CommonUI';

interface QuickPresetsBarProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const QuickPresetsBar: React.FC<QuickPresetsBarProps> = ({
  data,
  updateData,
  formatMoney
}) => {
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetAmount, setPresetAmount] = useState('');
  const [presetCategory, setPresetCategory] = useState<string>(Category.SNACKS);
  const [justLoggedId, setJustLoggedId] = useState<string | null>(null);
  const [dismissedBackup, setDismissedBackup] = useState(false);

  const currency = data.settings.currencySymbol || '৳';
  const templates = data.templates || [];
  const expenseCategories = useMemo(
    () => (data.categories || []).filter(c => c.type === TransactionType.EXPENSE && c.name !== 'Transfer'),
    [data.categories]
  );

  // Gentle monthly backup reminder: only when user has >= 10 transactions and hasn't backed up in 30 days
  const shouldRemindBackup = useMemo(() => {
    if (dismissedBackup) return false;
    if ((data.transactions || []).length < 10) return false;
    const last = data.settings?.lastBackupAt;
    if (!last) return true;
    const ms = new Date(last).getTime();
    return !isFinite(ms) || Date.now() - ms > THIRTY_DAYS_MS;
  }, [data.transactions, data.settings?.lastBackupAt, dismissedBackup]);

  const handleOneTapLog = (tpl: TransactionTemplate) => {
    const nowIso = new Date().toISOString();
    const activeEvent = (data.events || []).find(e => e.isActive);
    const tx: Transaction = {
      id: `tx_preset_${crypto.randomUUID()}`,
      amount: tpl.amount,
      type: tpl.type || TransactionType.EXPENSE,
      category: tpl.category,
      date: nowIso,
      note: tpl.note || tpl.name,
      walletId: data.currentWalletId || data.wallets[0]?.id || 'main',
      eventId: (tpl.type || TransactionType.EXPENSE) === TransactionType.EXPENSE && activeEvent ? activeEvent.id : undefined,
      updated_at: nowIso
    };
    updateData({ transactions: [tx, ...(data.transactions || [])] });
    Haptics.success();
    setJustLoggedId(tpl.id);
    setTimeout(() => setJustLoggedId(prev => (prev === tpl.id ? null : prev)), 1400);
  };

  const handleCreatePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(presetAmount);
    if (!presetName.trim() || !amt || amt <= 0) return;

    const newTpl: TransactionTemplate = {
      id: `tpl_${crypto.randomUUID()}`,
      name: presetName.trim(),
      amount: amt,
      type: TransactionType.EXPENSE,
      category: presetCategory,
      note: presetName.trim(),
      updated_at: new Date().toISOString()
    };

    updateData({ templates: [newTpl, ...templates] });
    Haptics.success();
    setPresetName('');
    setPresetAmount('');
    setIsAddOpen(false);
  };

  const handleDeletePreset = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    Haptics.light();
    updateData({ templates: templates.filter(t => t.id !== id) });
  };

  const handleQuickJsonBackup = () => {
    const payload = VaultBackupService.serializePlainBackup(data);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const stamp = new Date().toISOString().split('T')[0];
    saveAs(blob, `trackxpense_backup_${stamp}.json`);
    updateData({
      settings: {
        ...data.settings,
        lastBackupAt: new Date().toISOString()
      }
    });
    Haptics.success();
  };

  return (
    <div className="space-y-2">
      {/* Monthly Backup Reminder */}
      {shouldRemindBackup && (
        <div className="px-3.5 py-2 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-between gap-3 text-[12px]">
          <div className="flex items-center gap-2 text-[var(--text-secondary)] min-w-0">
            <DownloadSimple size={14} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />
            <span className="truncate">
              Monthly backup reminder: save a local JSON snapshot of your ledger.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleQuickJsonBackup}
              className="btn btn--outline h-[26px] px-2.5 text-[11px]"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => setDismissedBackup(true)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Dismiss backup reminder"
            >
              <X size={13} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* One-Tap Custom Presets Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        <span className="text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1 shrink-0 pr-1">
          <Lightning size={12} strokeWidth={1.5} />
          Quick presets:
        </span>

        {templates.map(tpl => {
          const isLogged = justLoggedId === tpl.id;
          return (
            <div
              key={tpl.id}
              onClick={() => handleOneTapLog(tpl)}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && handleOneTapLog(tpl)}
              className={`group inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-[6px] border text-[11.5px] shrink-0 cursor-pointer transition-colors ${
                isLogged
                  ? 'bg-[var(--status-success-bg)] border-[var(--status-success-fg)]/40 text-[var(--status-success-fg)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--border-active)] text-[var(--text-primary)]'
              }`}
              title={`One-tap log ${tpl.name} (${formatMoney(tpl.amount, currency)})`}
            >
              <span className="font-medium">{isLogged ? 'Logged!' : tpl.name}</span>
              {!isLogged && (
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {formatMoney(tpl.amount, currency)}
                </span>
              )}
              <button
                type="button"
                onClick={e => handleDeletePreset(tpl.id, e)}
                className="text-[var(--text-muted)] hover:text-[var(--status-error-fg)] opacity-60 group-hover:opacity-100 ml-0.5 cursor-pointer"
                aria-label={`Remove preset ${tpl.name}`}
              >
                <X size={10} strokeWidth={1.5} />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            Haptics.light();
            setIsAddOpen(true);
          }}
          className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-[6px] border border-dashed border-[var(--border-default)] hover:border-[var(--border-active)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
        >
          <Plus size={11} strokeWidth={1.5} />
          <span>Add preset</span>
        </button>
      </div>

      {/* Add Preset Modal */}
      <Modal isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} title="Add one-tap preset">
        <form onSubmit={handleCreatePreset} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Preset label</label>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Palashi Tea, Rickshaw, Hall Lunch..."
              value={presetName}
              onChange={e => setPresetName(e.target.value)}
              className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Amount ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="40"
                value={presetAmount}
                onChange={e => setPresetAmount(e.target.value)}
                className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Category</label>
              <GlassSelect
                value={presetCategory}
                onChange={setPresetCategory}
                searchable={false}
                options={expenseCategories.map(c => ({ value: c.name, label: c.name }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsAddOpen(false)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
              Cancel
            </button>
            <button type="submit" className="btn btn--primary h-[32px] px-4 text-[12px]">
              Save preset
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
