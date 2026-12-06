import React, { useMemo, useState } from 'react';
import {
  Plus,
  Target,
  ShoppingBag,
  Warning,
  Trash,
  Wallet as WalletIcon,
  CalendarBlank,
  CheckCircle
} from '@phosphor-icons/react';
import { AppData, Category, GoalBucket } from '../types';
import { GuardrailsEngine } from '../services/GuardrailsEngine';
import { Haptics } from '../services/haptics';
import { LayerCard } from './shared/LayerCard';
import { Modal } from './shared/Modal';
import { GlassDateInput, GlassSelect, ToggleSwitch } from './shared/CommonUI';

interface GoalsViewProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
}

export const GoalsView: React.FC<GoalsViewProps> = ({ data, updateData, formatMoney }) => {
  const [tab, setTab] = useState<'ACTIVE' | 'COMPLETED'>('ACTIVE');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Create bucket form
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [savedAmount, setSavedAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [linkedWalletId, setLinkedWalletId] = useState('');
  const [priority, setPriority] = useState('1');

  // Fund modal
  const [fundTarget, setFundTarget] = useState<GoalBucket | null>(null);
  const [fundDelta, setFundDelta] = useState('');

  // Spend from Bucket modal
  const [spendTarget, setSpendTarget] = useState<GoalBucket | null>(null);
  const [actualCost, setActualCost] = useState('');
  const [spendWalletId, setSpendWalletId] = useState(data.currentWalletId || data.wallets[0]?.id || 'main');
  const [markOutlier, setMarkOutlier] = useState(true);
  const [rollSurplusToId, setRollSurplusToId] = useState('');

  // Emergency raid modal
  const [isRaidOpen, setIsRaidOpen] = useState(false);
  const [raidBucketId, setRaidBucketId] = useState('');

  const currency = data.settings.currencySymbol || '৳';
  const buckets = data.goalBuckets || [];
  const safe = useMemo(() => GuardrailsEngine.getSafeToSpend(data), [data]);

  const activeBuckets = useMemo(
    () => buckets.filter(b => !b.isCompleted).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)),
    [buckets]
  );
  const completedBuckets = useMemo(() => buckets.filter(b => b.isCompleted), [buckets]);
  const visibleBuckets = tab === 'ACTIVE' ? activeBuckets : completedBuckets;

  const unlinkedActiveBuckets = useMemo(
    () => activeBuckets.filter(b => !b.linkedWalletId && b.savedAmount > 0),
    [activeBuckets]
  );

  const resetCreateForm = () => {
    setName('');
    setTargetAmount('');
    setSavedAmount('');
    setTargetDate('');
    setLinkedWalletId('');
    setPriority(String(activeBuckets.length + 1));
  };

  const handleCreateBucket = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseFloat(targetAmount);
    if (!name.trim() || !target || target <= 0) return;

    const nowIso = new Date().toISOString();
    const newBucket: GoalBucket = {
      id: `goal_${crypto.randomUUID()}`,
      name: name.trim(),
      targetAmount: target,
      savedAmount: Math.max(0, parseFloat(savedAmount) || 0),
      targetDate: targetDate || undefined,
      priority: Math.max(1, parseInt(priority, 10) || 1),
      linkedWalletId: linkedWalletId || undefined,
      category: Category.SHOPPING,
      isCompleted: false,
      createdAt: nowIso,
      updated_at: nowIso
    };

    updateData({ goalBuckets: [...buckets, newBucket] });
    Haptics.success();
    resetCreateForm();
    setIsCreateOpen(false);
  };

  const handleFundBucket = (isWithdraw: boolean = false) => {
    if (!fundTarget) return;
    const amt = parseFloat(fundDelta);
    if (!amt || amt <= 0) return;

    const nextSaved = Math.max(0, Math.round((fundTarget.savedAmount + (isWithdraw ? -amt : amt)) * 100) / 100);
    updateData({
      goalBuckets: buckets.map(b =>
        b.id === fundTarget.id ? { ...b, savedAmount: nextSaved, updated_at: new Date().toISOString() } : b
      )
    });
    Haptics.success();
    setFundTarget(null);
    setFundDelta('');
  };

  const openSpendModal = (bucket: GoalBucket) => {
    setSpendTarget(bucket);
    setActualCost(String(bucket.savedAmount || bucket.targetAmount));
    setSpendWalletId(bucket.linkedWalletId || data.currentWalletId || data.wallets[0]?.id || 'main');
    setMarkOutlier(true);
    setRollSurplusToId('');
  };

  const handleConfirmSpendFromBucket = () => {
    if (!spendTarget) return;
    const cost = parseFloat(actualCost);
    if (!cost || cost <= 0) return;

    const res = GuardrailsEngine.spendFromBucket(spendTarget, {
      actualCost: cost,
      walletId: spendWalletId,
      markOutlier,
      rollSurplusToBucketId: rollSurplusToId || undefined
    });

    const updatedBuckets = buckets.map(b => {
      if (b.id === spendTarget.id) return res.updatedBucket;
      if (res.surplus > 0 && res.surplusRolledToBucketId && b.id === res.surplusRolledToBucketId) {
        return {
          ...b,
          savedAmount: Math.round((b.savedAmount + res.surplus) * 100) / 100,
          updated_at: new Date().toISOString()
        };
      }
      return b;
    });

    updateData({
      goalBuckets: updatedBuckets,
      transactions: [res.transaction, ...data.transactions]
    });
    Haptics.success();
    setSpendTarget(null);
  };

  const handleConfirmEmergencyRaid = () => {
    const target = buckets.find(b => b.id === raidBucketId);
    if (!target || safe.raidShortfall <= 0) return;

    const { updatedBucket } = GuardrailsEngine.raidBucket(target, safe.raidShortfall);
    updateData({
      goalBuckets: buckets.map(b => (b.id === target.id ? updatedBucket : b))
    });
    Haptics.success();
    setIsRaidOpen(false);
  };

  const handleDeleteBucket = (id: string) => {
    Haptics.light();
    updateData({ goalBuckets: buckets.filter(b => b.id !== id) });
  };

  const parsedSpendCost = parseFloat(actualCost) || 0;
  const spendSurplus = spendTarget ? Math.max(0, spendTarget.savedAmount - parsedSpendCost) : 0;
  const spendOverage = spendTarget ? Math.max(0, parsedSpendCost - spendTarget.savedAmount) : 0;

  return (
    <div className="animate-in fade-in duration-300 w-full mx-auto pb-12 space-y-5 select-none">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] sm:text-[22px] font-semibold text-[var(--text-primary)]">
            Goal buckets
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Reserve sinking funds inside your liquid wallets without fake bank transfers, and spend without double-counting.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            Haptics.light();
            resetCreateForm();
            setIsCreateOpen(true);
          }}
          className="btn btn--primary px-4 text-sm flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <Plus size={15} strokeWidth={1.5} />
          <span>New goal bucket</span>
        </button>
      </div>

      {/* Emergency Raid Detection Banner */}
      {safe.needsEmergencyRaid && unlinkedActiveBuckets.length > 0 && (
        <div className="bg-[var(--status-error-bg)] border border-[var(--status-error-fg)]/40 rounded-[10px] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Warning size={18} strokeWidth={1.5} className="text-[var(--status-error-fg)] shrink-0 mt-0.5" />
            <div>
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Spendable pool is short by {formatMoney(safe.raidShortfall, currency)}
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                Recent spending dipped into reserved goal cash. Pick a goal bucket to absorb the shortfall and restore accurate safe-to-spend math.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setRaidBucketId(unlinkedActiveBuckets[0]?.id || '');
              setIsRaidOpen(true);
            }}
            className="btn btn--danger h-[32px] px-3.5 text-[12px] shrink-0 self-start sm:self-auto"
          >
            Cover shortfall
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">Reserved in buckets</span>
            <span className="text-[20px] font-semibold font-mono text-[var(--text-primary)] mt-0.5 block">
              {formatMoney(safe.virtualBucketsTotal, currency)}
            </span>
          </div>
          <Target size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </LayerCard>

        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">True spendable pool</span>
            <span
              className={`text-[20px] font-semibold font-mono mt-0.5 block ${
                safe.spendablePool < 0 ? 'text-[var(--status-error-fg)]' : 'text-[var(--status-success-fg)]'
              }`}
            >
              {formatMoney(safe.spendablePool, currency)}
            </span>
          </div>
          <WalletIcon size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </LayerCard>

        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">Daily safe limit</span>
            <span className="text-[20px] font-semibold font-mono text-[var(--text-primary)] mt-0.5 block">
              {formatMoney(safe.dailySafeLimit, currency)}
              <span className="text-[12px] font-sans font-normal text-[var(--text-muted)]"> / day</span>
            </span>
            <span className="text-[11px] text-[var(--text-secondary)] block">{safe.horizonLabel}</span>
          </div>
          <CalendarBlank size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </LayerCard>
      </div>

      {/* Underline Tabs */}
      <div className="border-b border-[var(--border-default)] flex items-center gap-6 pt-1">
        {(['ACTIVE', 'COMPLETED'] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => {
              Haptics.light();
              setTab(t);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer ${
              tab === t
                ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t === 'ACTIVE' ? `Active (${activeBuckets.length})` : `Completed (${completedBuckets.length})`}
          </button>
        ))}
      </div>

      {/* Bucket Cards */}
      {visibleBuckets.length === 0 ? (
        <LayerCard className="p-10 text-center flex flex-col items-center justify-center">
          <Target size={26} strokeWidth={1.5} className="text-[var(--text-muted)] mb-2.5" />
          <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
            {tab === 'ACTIVE' ? 'No active goal buckets' : 'No completed goals yet'}
          </h3>
          <p className="text-[13px] text-[var(--text-secondary)] max-w-md mt-1 mb-5">
            Create sinking funds for a Phone, Tour, Term Fee, or Laptop Repair. Funds stay safely carved out of your spendable cash.
          </p>
          {tab === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setIsCreateOpen(true);
              }}
              className="btn btn--primary h-[34px] px-4 text-[13px]"
            >
              <Plus size={14} strokeWidth={1.5} />
              <span>Create first bucket</span>
            </button>
          )}
        </LayerCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleBuckets.map(bucket => {
            const catchUp = GuardrailsEngine.getBucketCatchUp(bucket);
            const linkedWallet = bucket.linkedWalletId
              ? data.wallets.find(w => w.id === bucket.linkedWalletId)
              : null;

            return (
              <LayerCard key={bucket.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[15px] font-medium text-[var(--text-primary)] truncate">{bucket.name}</h3>
                        {bucket.isCompleted && (
                          <span className="pill text-[10.5px] py-0.5 px-2 bg-[var(--status-success-bg)] text-[var(--status-success-fg)] inline-flex items-center gap-1">
                            <CheckCircle size={11} strokeWidth={1.5} /> Completed
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                        {linkedWallet ? `Linked to ${linkedWallet.name}` : 'Virtual reserve inside liquid wallets'}
                        {bucket.targetDate ? ` · Target ${bucket.targetDate}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteBucket(bucket.id)}
                      className="btn btn--ghost btn--icon-sm text-[var(--text-muted)] hover:text-[var(--status-error-fg)]"
                      title="Delete goal bucket"
                    >
                      <Trash size={14} strokeWidth={1.5} />
                    </button>
                  </div>

                  {/* Progress Readout */}
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[19px] font-semibold font-mono text-[var(--text-primary)]">
                        {formatMoney(bucket.savedAmount, currency)}
                        <span className="text-[12.5px] font-normal text-[var(--text-muted)]">
                          {' '}
                          / {formatMoney(bucket.targetAmount, currency)}
                        </span>
                      </span>
                      <span className="text-[12px] font-mono text-[var(--text-secondary)]">{catchUp.progressPct}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          catchUp.progressPct >= 100 ? 'bg-[var(--status-success-fg)]' : 'bg-[var(--accent-solid)]'
                        }`}
                        style={{ width: `${catchUp.progressPct}%` }}
                      />
                    </div>
                    {!bucket.isCompleted && catchUp.requiredWeekly !== null && catchUp.remaining > 0 && (
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] pt-0.5">
                        <span>
                          Need <span className="font-mono text-[var(--text-primary)]">{formatMoney(catchUp.requiredWeekly, currency)}/wk</span>
                          {catchUp.daysRemaining !== null && catchUp.daysRemaining >= 0 ? ` (${catchUp.daysRemaining}d left)` : ' (overdue)'}
                        </span>
                        {catchUp.slipDays > 0 && (
                          <span className="text-[var(--status-warning-fg)] font-mono">+{catchUp.slipDays}d slip at current pace</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {!bucket.isCompleted && (
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-default)]">
                    <button
                      type="button"
                      onClick={() => {
                        setFundTarget(bucket);
                        setFundDelta('');
                      }}
                      className="btn btn--outline h-[30px] px-3 text-[12px]"
                    >
                      <Plus size={13} strokeWidth={1.5} />
                      <span>Fund / Adjust</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openSpendModal(bucket)}
                      className="btn btn--primary h-[30px] px-3 text-[12px]"
                    >
                      <ShoppingBag size={13} strokeWidth={1.5} />
                      <span>Spend from bucket</span>
                    </button>
                  </div>
                )}
              </LayerCard>
            );
          })}
        </div>
      )}

      {/* Modal: Create Goal Bucket */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Create goal bucket">
        <form onSubmit={handleCreateBucket} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Goal name</label>
            <input
              type="text"
              required
              placeholder="e.g. New Phone, Cox's Bazar Tour, Term Fee..."
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Target amount ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="20000"
                value={targetAmount}
                onChange={e => setTargetAmount(e.target.value)}
                className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Already saved ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={savedAmount}
                onChange={e => setSavedAmount(e.target.value)}
                className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Target date (optional)</label>
              <GlassDateInput value={targetDate} onChange={setTargetDate} />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Priority (1 = top)</label>
              <input
                type="number"
                min={1}
                value={priority}
                onChange={e => setPriority(e.target.value)}
                className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Backing source</label>
            <GlassSelect
              value={linkedWalletId}
              onChange={setLinkedWalletId}
              searchable={false}
              options={[
                { value: '', label: 'Virtual reserve (inside liquid spendable wallets)' },
                ...data.wallets.map(w => ({ value: w.id, label: `Linked to physical wallet: ${w.name}` }))
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsCreateOpen(false)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
              Cancel
            </button>
            <button type="submit" className="btn btn--primary h-[32px] px-4 text-[12px]">
              Create bucket
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Fund / Withdraw Bucket */}
      <Modal isOpen={!!fundTarget} onClose={() => setFundTarget(null)} title={`Allocate — ${fundTarget?.name || ''}`}>
        {fundTarget && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[13px]">
              <span className="text-[var(--text-secondary)]">Currently reserved</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {formatMoney(fundTarget.savedAmount, currency)} / {formatMoney(fundTarget.targetAmount, currency)}
              </span>
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Amount ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                placeholder="e.g. 1000"
                value={fundDelta}
                onChange={e => setFundDelta(e.target.value)}
                className="w-full h-[38px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-[15px] text-[var(--text-primary)] outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleFundBucket(true)}
                disabled={!fundDelta || parseFloat(fundDelta) <= 0}
                className="btn btn--outline h-[32px] px-3.5 text-[12px]"
              >
                Release to spendable
              </button>
              <button
                type="button"
                onClick={() => handleFundBucket(false)}
                disabled={!fundDelta || parseFloat(fundDelta) <= 0}
                className="btn btn--primary h-[32px] px-4 text-[12px]"
              >
                + Add to bucket
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Spend from Bucket (No Double-Counting) */}
      <Modal isOpen={!!spendTarget} onClose={() => setSpendTarget(null)} title={`Spend from bucket — ${spendTarget?.name || ''}`}>
        {spendTarget && (
          <div className="space-y-4">
            <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
              Logs the real-world purchase from your chosen wallet and releases this bucket&apos;s{' '}
              <span className="font-mono text-[var(--text-primary)]">{formatMoney(spendTarget.savedAmount, currency)}</span>{' '}
              reserve back to zero so your spendable pool isn&apos;t double-hit.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Actual cost ({currency})</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={actualCost}
                  onChange={e => setActualCost(e.target.value)}
                  className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Paid from wallet</label>
                <GlassSelect
                  value={spendWalletId}
                  onChange={setSpendWalletId}
                  searchable={false}
                  options={data.wallets.map(w => ({ value: w.id, label: w.name }))}
                />
              </div>
            </div>

            {spendSurplus > 0 && (
              <div className="space-y-2 p-3 rounded-[8px] bg-[var(--status-success-bg)] border border-[var(--status-success-fg)]/30">
                <div className="text-[12.5px] font-medium text-[var(--status-success-fg)]">
                  Under budget by {formatMoney(spendSurplus, currency)}
                </div>
                <GlassSelect
                  value={rollSurplusToId}
                  onChange={setRollSurplusToId}
                  searchable={false}
                  options={[
                    { value: '', label: 'Release leftover back into spendable pool' },
                    ...activeBuckets
                      .filter(b => b.id !== spendTarget.id)
                      .map(b => ({ value: b.id, label: `Roll surplus into: ${b.name}` }))
                  ]}
                />
              </div>
            )}

            {spendOverage > 0 && (
              <div className="p-3 rounded-[8px] bg-[var(--status-warning-bg)] border border-[var(--status-warning-fg)]/30 text-[12.5px] text-[var(--status-warning-fg)]">
                Over budget by {formatMoney(spendOverage, currency)} — only this extra amount will deduct from your current spendable pool.
              </div>
            )}

            <div className="flex items-center justify-between">
              <div>
                <span className="text-[13px] font-medium text-[var(--text-primary)] block">Flag purchase as outlier</span>
                <span className="text-[11px] text-[var(--text-muted)]">Keeps monthly spending averages &amp; runway clean</span>
              </div>
              <ToggleSwitch checked={markOutlier} onChange={setMarkOutlier} />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSpendTarget(null)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSpendFromBucket}
                disabled={parsedSpendCost <= 0}
                className="btn btn--primary h-[32px] px-4 text-[12px]"
              >
                Confirm purchase
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Emergency Raid */}
      <Modal isOpen={isRaidOpen} onClose={() => setIsRaidOpen(false)} title="Cover spendable shortfall">
        <div className="space-y-4">
          <p className="text-[13px] text-[var(--text-secondary)]">
            Choose which virtual goal bucket should shrink by up to{' '}
            <span className="font-mono font-semibold text-[var(--status-error-fg)]">
              {formatMoney(safe.raidShortfall, currency)}
            </span>{' '}
            to cover your negative spendable pool.
          </p>
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Bucket to raid</label>
            <GlassSelect
              value={raidBucketId}
              onChange={setRaidBucketId}
              searchable={false}
              options={unlinkedActiveBuckets.map(b => ({
                value: b.id,
                label: `${b.name} (${formatMoney(b.savedAmount, currency)} saved)`
              }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsRaidOpen(false)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
              Cancel
            </button>
            <button type="button" onClick={handleConfirmEmergencyRaid} className="btn btn--danger h-[32px] px-4 text-[12px]">
              Shrink bucket
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
