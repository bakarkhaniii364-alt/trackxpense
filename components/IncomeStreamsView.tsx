import React, { useMemo, useState } from 'react';
import {
  Plus,
  CalendarBlank,
  ChalkboardTeacher,
  Briefcase,
  Pause,
  Play,
  Check,
  Archive,
  Trash,
  Wallet as WalletIcon,
  Receipt
} from '@phosphor-icons/react';
import {
  AppData,
  Category,
  IncomeStream,
  IncomeStreamMode,
  ProjectStage,
  Transaction,
  TransactionType
} from '../types';
import { IncomeEngine } from '../services/IncomeEngine';
import { Haptics } from '../services/haptics';
import { LayerCard } from './shared/LayerCard';
import { Modal } from './shared/Modal';
import { GlassDateInput, GlassSelect, ToggleSwitch } from './shared/CommonUI';

interface IncomeStreamsViewProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
}

type StreamTab = 'ALL' | 'milestone' | 'calendar' | 'project' | 'archived';

export const IncomeStreamsView: React.FC<IncomeStreamsViewProps> = ({
  data,
  updateData,
  formatMoney
}) => {
  const [activeTab, setActiveTab] = useState<StreamTab>('ALL');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Create form state
  const [mode, setMode] = useState<IncomeStreamMode>('milestone');
  const [name, setName] = useState('');
  const [expectedAmount, setExpectedAmount] = useState('');
  const [walletId, setWalletId] = useState(data.currentWalletId || data.wallets[0]?.id || 'main');
  const [cadence, setCadence] = useState<'MONTHLY' | 'WEEKLY'>('MONTHLY');
  const [nextPayday, setNextPayday] = useState(() => new Date().toISOString().split('T')[0]);
  const [targetCount, setTargetCount] = useState('12');
  const [completedCount, setCompletedCount] = useState('0');
  const [projectStages, setProjectStages] = useState<Array<{ label: string; amount: string }>>([
    { label: '50% Advance', amount: '' },
    { label: '50% Delivery', amount: '' }
  ]);

  // Collect / Prorate / Project Expense modals
  const [collectTarget, setCollectTarget] = useState<IncomeStream | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectWalletId, setCollectWalletId] = useState('');
  const [rolloverExtra, setRolloverExtra] = useState(true);

  const [prorateTarget, setProrateTarget] = useState<IncomeStream | null>(null);
  const [prorateAmount, setProrateAmount] = useState('');

  const [expenseTarget, setExpenseTarget] = useState<IncomeStream | null>(null);
  const [projectExpenseAmount, setProjectExpenseAmount] = useState('');
  const [projectExpenseNote, setProjectExpenseNote] = useState('');

  const streams = data.incomeStreams || [];
  const currency = data.settings.currencySymbol || '৳';

  const activeStreams = useMemo(() => streams.filter(s => !s.isArchived), [streams]);
  const nextInflow = useMemo(() => IncomeEngine.getNextProjectedInflow(streams), [streams]);
  const totalPending = useMemo(
    () => activeStreams.reduce((sum, s) => sum + (s.pendingAmount || 0), 0),
    [activeStreams]
  );

  const filteredStreams = useMemo(() => {
    if (activeTab === 'archived') return streams.filter(s => s.isArchived);
    if (activeTab === 'ALL') return activeStreams;
    return activeStreams.filter(s => s.mode === activeTab);
  }, [streams, activeStreams, activeTab]);

  const resetCreateForm = () => {
    setName('');
    setExpectedAmount('');
    setWalletId(data.currentWalletId || data.wallets[0]?.id || 'main');
    setTargetCount('12');
    setCompletedCount('0');
    setCadence('MONTHLY');
    setNextPayday(new Date().toISOString().split('T')[0]);
    setProjectStages([
      { label: '50% Advance', amount: '' },
      { label: '50% Delivery', amount: '' }
    ]);
  };

  const handleCreateStream = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;

    const nowIso = new Date().toISOString();
    let parsedExpected = parseFloat(expectedAmount) || 0;
    let builtStages: ProjectStage[] | undefined;

    if (mode === 'project') {
      builtStages = projectStages
        .map(st => ({
          id: `st_${crypto.randomUUID()}`,
          label: st.label.trim() || 'Milestone',
          amount: parseFloat(st.amount) || 0,
          isPaid: false
        }))
        .filter(st => st.amount > 0);
      if (builtStages.length > 0) {
        parsedExpected = builtStages.reduce((s, st) => s + st.amount, 0);
      }
    }

    if (parsedExpected <= 0) return;

    const category =
      mode === 'milestone' ? Category.TUITION : mode === 'project' ? Category.GIG : Category.SALARY;

    const newStream: IncomeStream = {
      id: `inc_${crypto.randomUUID()}`,
      name: cleanName,
      mode,
      expectedAmount: parsedExpected,
      walletId,
      category,
      isPaused: false,
      isArchived: false,
      cadence: mode === 'calendar' ? cadence : undefined,
      nextPayday: mode === 'calendar' ? nextPayday : undefined,
      targetCount: mode === 'milestone' ? Math.max(1, parseInt(targetCount, 10) || 12) : undefined,
      completedCount: mode === 'milestone' ? Math.max(0, parseInt(completedCount, 10) || 0) : undefined,
      classTimestamps: mode === 'milestone' ? [] : undefined,
      pendingAmount: 0,
      stages: builtStages,
      createdAt: nowIso,
      updated_at: nowIso
    };

    updateData({ incomeStreams: [newStream, ...streams] });
    Haptics.success();
    resetCreateForm();
    setIsCreateOpen(false);
  };

  const handleLogClass = (stream: IncomeStream) => {
    Haptics.light();
    const updated = IncomeEngine.logClassSession(stream);
    updateData({
      incomeStreams: streams.map(s => (s.id === stream.id ? updated : s))
    });
  };

  const handleTogglePause = (stream: IncomeStream) => {
    Haptics.light();
    updateData({
      incomeStreams: streams.map(s =>
        s.id === stream.id ? { ...s, isPaused: !s.isPaused, updated_at: new Date().toISOString() } : s
      )
    });
  };

  const handleDeleteStream = (id: string) => {
    Haptics.light();
    updateData({ incomeStreams: streams.filter(s => s.id !== id) });
  };

  const openCollectModal = (stream: IncomeStream) => {
    setCollectTarget(stream);
    const due = stream.expectedAmount + (stream.pendingAmount || 0);
    setCollectAmount(String(due));
    setCollectWalletId(stream.walletId || data.currentWalletId);
    setRolloverExtra(true);
  };

  const handleConfirmCollect = () => {
    if (!collectTarget) return;
    const paid = parseFloat(collectAmount) || 0;
    if (paid < 0) return;

    const res =
      collectTarget.mode === 'calendar'
        ? IncomeEngine.collectCalendarPayout(collectTarget, paid, new Date().toISOString(), collectWalletId)
        : IncomeEngine.collectMilestonePayout(collectTarget, paid, {
            rolloverExtraClasses: rolloverExtra,
            walletId: collectWalletId
          });

    updateData({
      incomeStreams: streams.map(s => (s.id === collectTarget.id ? res.updatedStream : s)),
      transactions: res.transaction ? [res.transaction, ...data.transactions] : data.transactions
    });
    Haptics.success();
    setCollectTarget(null);
  };

  const handleConfirmProrate = () => {
    if (!prorateTarget) return;
    const settled = parseFloat(prorateAmount) || 0;
    const res = IncomeEngine.closeAndProrateStream(prorateTarget, settled);
    updateData({
      incomeStreams: streams.map(s => (s.id === prorateTarget.id ? res.updatedStream : s)),
      transactions: res.transaction ? [res.transaction, ...data.transactions] : data.transactions
    });
    Haptics.success();
    setProrateTarget(null);
    setProrateAmount('');
  };

  const handleCollectStage = (stream: IncomeStream, stageId: string) => {
    const res = IncomeEngine.collectProjectStage(stream, stageId);
    if (!res.transaction) return;
    updateData({
      incomeStreams: streams.map(s => (s.id === stream.id ? res.updatedStream : s)),
      transactions: [res.transaction, ...data.transactions]
    });
    Haptics.success();
  };

  const handleLogProjectExpense = () => {
    if (!expenseTarget) return;
    const amt = parseFloat(projectExpenseAmount);
    if (!amt || amt <= 0) return;

    const tx: Transaction = {
      id: `tx_pexp_${crypto.randomUUID()}`,
      amount: amt,
      type: TransactionType.EXPENSE,
      category: Category.OTHER,
      date: new Date().toISOString(),
      note: projectExpenseNote.trim()
        ? `${expenseTarget.name}: ${projectExpenseNote.trim()}`
        : `${expenseTarget.name} project cost`,
      walletId: expenseTarget.walletId || data.currentWalletId,
      incomeStreamId: expenseTarget.id,
      updated_at: new Date().toISOString()
    };

    updateData({ transactions: [tx, ...data.transactions] });
    Haptics.success();
    setExpenseTarget(null);
    setProjectExpenseAmount('');
    setProjectExpenseNote('');
  };

  return (
    <div className="animate-in fade-in duration-300 w-full mx-auto pb-12 space-y-5 select-none">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] sm:text-[22px] font-semibold text-[var(--text-primary)]">
            Income streams
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Track allowances, class-counter tuitions, and freelance deliverables with live payday projections.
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
          <span>Add stream</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">Active streams</span>
            <span className="text-[20px] font-semibold font-mono text-[var(--text-primary)] mt-0.5 block">
              {activeStreams.length}
            </span>
          </div>
          <ChalkboardTeacher size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </LayerCard>

        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div className="min-w-0 pr-2">
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">Next projected inflow</span>
            {nextInflow ? (
              <>
                <span className="text-[18px] font-semibold font-mono text-[var(--status-success-fg)] mt-0.5 block">
                  {nextInflow.daysAway === 0 ? 'Ready now' : `In ${nextInflow.daysAway}d`} · {formatMoney(nextInflow.expectedAmount, currency)}
                </span>
                <span className="text-[11.5px] text-[var(--text-secondary)] truncate block">
                  {nextInflow.streamName} ({nextInflow.dateIso})
                </span>
              </>
            ) : (
              <span className="text-[15px] font-medium text-[var(--text-secondary)] mt-1 block">No active schedule</span>
            )}
          </div>
          <CalendarBlank size={20} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
        </LayerCard>

        <LayerCard className="px-5 py-4 flex items-center justify-between">
          <div>
            <span className="text-[12px] font-medium text-[var(--text-muted)] block">Pending tuition balance</span>
            <span className="text-[20px] font-semibold font-mono text-[var(--status-warning-fg)] mt-0.5 block">
              {formatMoney(totalPending, currency)}
            </span>
          </div>
          <Briefcase size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </LayerCard>
      </div>

      {/* Underline Filter Tabs */}
      <div className="border-b border-[var(--border-default)] flex items-center gap-6 overflow-x-auto no-scrollbar pt-1">
        {(
          [
            { id: 'ALL', label: `Active (${activeStreams.length})` },
            { id: 'milestone', label: 'Tuitions' },
            { id: 'calendar', label: 'Calendar' },
            { id: 'project', label: 'Projects' },
            { id: 'archived', label: 'Archived' }
          ] as Array<{ id: StreamTab; label: string }>
        ).map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              Haptics.light();
              setActiveTab(tab.id);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Stream Cards */}
      {filteredStreams.length === 0 ? (
        <LayerCard className="p-10 text-center flex flex-col items-center justify-center">
          <ChalkboardTeacher size={26} strokeWidth={1.5} className="text-[var(--text-muted)] mb-2.5" />
          <h3 className="text-[15px] font-medium text-[var(--text-primary)]">No income streams yet</h3>
          <p className="text-[13px] text-[var(--text-secondary)] max-w-md mt-1 mb-5">
            Add your monthly allowance, 12-class tuitions with a +1 Class counter, or freelance gigs with milestone stages.
          </p>
          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setIsCreateOpen(true);
            }}
            className="btn btn--primary h-[34px] px-4 text-[13px]"
          >
            <Plus size={14} strokeWidth={1.5} />
            <span>Add first stream</span>
          </button>
        </LayerCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredStreams.map(stream => {
            const walletName = data.wallets.find(w => w.id === stream.walletId)?.name || 'Main Wallet';
            const projection = IncomeEngine.projectNextPayday(stream);
            const avgRate = stream.mode === 'milestone' ? IncomeEngine.getAverageClassesPerWeek(stream) : null;
            const profit = stream.mode === 'project' ? IncomeEngine.getProjectNetProfit(stream, data.transactions) : null;
            const completed = stream.completedCount || 0;
            const target = stream.targetCount || 12;
            const progressPct = Math.min(100, Math.round((completed / Math.max(1, target)) * 100));

            return (
              <LayerCard key={stream.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[15px] font-medium text-[var(--text-primary)] truncate">{stream.name}</h3>
                        <span className="pill text-[10.5px] py-0.5 px-2 bg-[var(--bg-subtle)] text-[var(--text-secondary)] capitalize">
                          {stream.mode === 'milestone' ? 'Tuition' : stream.mode}
                        </span>
                        {stream.isPaused && (
                          <span className="pill pill--warning text-[10.5px] py-0.5 px-2">Paused</span>
                        )}
                        {stream.isArchived && (
                          <span className="pill text-[10.5px] py-0.5 px-2 bg-[var(--bg-subtle)] text-[var(--text-muted)]">Archived</span>
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                        {walletName} · Expected {formatMoney(stream.expectedAmount, currency)}
                        {(stream.pendingAmount || 0) > 0 && (
                          <span className="text-[var(--status-warning-fg)] font-mono ml-1.5">
                            (+{formatMoney(stream.pendingAmount || 0, currency)} pending)
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!stream.isArchived && (
                        <button
                          type="button"
                          onClick={() => handleTogglePause(stream)}
                          className="btn btn--ghost btn--icon-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          title={stream.isPaused ? 'Resume stream' : 'Pause stream (e.g. exam break)'}
                        >
                          {stream.isPaused ? <Play size={14} strokeWidth={1.5} /> : <Pause size={14} strokeWidth={1.5} />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteStream(stream.id)}
                        className="btn btn--ghost btn--icon-sm text-[var(--text-muted)] hover:text-[var(--status-error-fg)]"
                        title="Delete stream"
                      >
                        <Trash size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {/* Mode-specific Body */}
                  {stream.mode === 'milestone' && (
                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between">
                        <span className="text-[20px] font-semibold font-mono text-[var(--text-primary)]">
                          {completed} / {target} <span className="text-[12px] font-sans font-normal text-[var(--text-secondary)]">classes</span>
                        </span>
                        <span className="text-[12px] text-[var(--text-secondary)] font-mono">
                          {stream.isPaused
                            ? 'Payday paused'
                            : projection
                              ? projection.daysAway === 0
                                ? 'Ready to collect'
                                : `Est. ${projection.dateIso} (${projection.daysAway}d)`
                              : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            completed >= target ? 'bg-[var(--status-success-fg)]' : 'bg-[var(--accent-solid)]'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                        <span>{avgRate ? `Pace: ${avgRate} classes/wk` : 'Log 2+ classes to calibrate pace'}</span>
                        {completed > target && (
                          <span className="text-[var(--status-success-fg)] font-mono">+{completed - target} rollover ready</span>
                        )}
                      </div>
                    </div>
                  )}

                  {stream.mode === 'calendar' && (
                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] bg-[var(--bg-subtle)]/50 border border-[var(--border-default)] text-[12.5px]">
                      <span className="text-[var(--text-secondary)]">
                        {stream.cadence === 'WEEKLY' ? 'Weekly' : 'Monthly'} schedule
                      </span>
                      <span className="font-mono text-[var(--text-primary)]">
                        {stream.isPaused ? 'Paused' : projection ? `${projection.dateIso} (${projection.daysAway}d)` : stream.nextPayday || '—'}
                      </span>
                    </div>
                  )}

                  {stream.mode === 'project' && profit && (
                    <div className="space-y-2.5">
                      <div className="space-y-1.5">
                        {(stream.stages || []).map(st => (
                          <div
                            key={st.id}
                            className="flex items-center justify-between px-3 py-2 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-page)]/50 text-[12.5px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.isPaid ? 'bg-[var(--status-success-fg)]' : 'bg-[var(--text-muted)]'}`} />
                              <span className={`truncate ${st.isPaid ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                                {st.label}
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="font-mono text-[var(--text-primary)]">{formatMoney(st.amount, currency)}</span>
                              {!st.isPaid && !stream.isArchived && (
                                <button
                                  type="button"
                                  onClick={() => handleCollectStage(stream, st.id)}
                                  className="btn btn--outline h-[24px] px-2 text-[11px]"
                                >
                                  Collect
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[11.5px]">
                        <div>
                          <span className="text-[var(--text-muted)] block">Paid</span>
                          <span className="font-mono font-medium text-[var(--text-primary)]">{formatMoney(profit.grossPaid, currency)}</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block">Costs</span>
                          <span className="font-mono font-medium text-[var(--status-error-fg)]">{formatMoney(profit.linkedExpenses, currency)}</span>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block">Net profit</span>
                          <span className="font-mono font-semibold text-[var(--status-success-fg)]">{formatMoney(profit.netProfit, currency)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                {!stream.isArchived && (
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-default)]">
                    {stream.mode === 'milestone' && (
                      <>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLogClass(stream)}
                            className="btn btn--primary h-[30px] px-3 text-[12px]"
                          >
                            +1 Class
                          </button>
                          <button
                            type="button"
                            onClick={() => openCollectModal(stream)}
                            className="btn btn--outline h-[30px] px-3 text-[12px]"
                          >
                            Collect
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setProrateTarget(stream);
                            const suggested = Math.round((stream.expectedAmount * completed) / Math.max(1, target));
                            setProrateAmount(String(suggested));
                          }}
                          className="btn btn--ghost h-[30px] px-2.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <Archive size={13} strokeWidth={1.5} />
                          <span>Close / Prorate</span>
                        </button>
                      </>
                    )}

                    {stream.mode === 'calendar' && (
                      <button
                        type="button"
                        onClick={() => openCollectModal(stream)}
                        className="btn btn--primary h-[30px] px-3 text-[12px]"
                      >
                        <Check size={13} strokeWidth={1.5} />
                        <span>Log inflow</span>
                      </button>
                    )}

                    {stream.mode === 'project' && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpenseTarget(stream);
                          setProjectExpenseAmount('');
                          setProjectExpenseNote('');
                        }}
                        className="btn btn--outline h-[30px] px-3 text-[12px]"
                      >
                        <Receipt size={13} strokeWidth={1.5} />
                        <span>Log project expense</span>
                      </button>
                    )}
                  </div>
                )}
              </LayerCard>
            );
          })}
        </div>
      )}

      {/* Modal: Add Income Stream */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Add income stream">
        <form onSubmit={handleCreateStream} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Stream type</label>
            <div className="tabs !flex w-full">
              {(
                [
                  { id: 'milestone', label: 'Tuition (Classes)' },
                  { id: 'calendar', label: 'Calendar' },
                  { id: 'project', label: 'Freelance' }
                ] as Array<{ id: IncomeStreamMode; label: string }>
              ).map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`tab flex-1 justify-center ${mode === m.id ? 'is-active' : ''}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Name</label>
            <input
              type="text"
              required
              placeholder={
                mode === 'milestone'
                  ? 'e.g. Class 10 Physics Tuition'
                  : mode === 'calendar'
                    ? 'e.g. Monthly Family Allowance'
                    : 'e.g. Landing Page Redesign'
              }
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {mode !== 'project' && (
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Expected payout ({currency})</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="6000"
                  value={expectedAmount}
                  onChange={e => setExpectedAmount(e.target.value)}
                  className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Default wallet</label>
              <GlassSelect
                value={walletId}
                onChange={setWalletId}
                searchable={false}
                options={data.wallets.map(w => ({
                  value: w.id,
                  label: w.name,
                  icon: <WalletIcon size={14} className="text-[var(--text-muted)]" />
                }))}
              />
            </div>
          </div>

          {mode === 'milestone' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Classes per cycle</label>
                <input
                  type="number"
                  min={1}
                  value={targetCount}
                  onChange={e => setTargetCount(e.target.value)}
                  className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Already completed</label>
                <input
                  type="number"
                  min={0}
                  value={completedCount}
                  onChange={e => setCompletedCount(e.target.value)}
                  className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
            </div>
          )}

          {mode === 'calendar' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Cadence</label>
                <div className="tabs !flex w-full">
                  <button
                    type="button"
                    onClick={() => setCadence('MONTHLY')}
                    className={`tab flex-1 justify-center ${cadence === 'MONTHLY' ? 'is-active' : ''}`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setCadence('WEEKLY')}
                    className={`tab flex-1 justify-center ${cadence === 'WEEKLY' ? 'is-active' : ''}`}
                  >
                    Weekly
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[13px] font-medium text-[var(--text-primary)]">Next payday</label>
                <GlassDateInput value={nextPayday} onChange={setNextPayday} />
              </div>
            </div>
          )}

          {mode === 'project' && (
            <div className="space-y-2">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Payment milestones</label>
              {projectStages.map((st, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={st.label}
                    onChange={e => {
                      const next = [...projectStages];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setProjectStages(next);
                    }}
                    placeholder="Stage label"
                    className="flex-1 h-[34px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-2.5 text-[13px] text-[var(--text-primary)] outline-none"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={st.amount}
                    onChange={e => {
                      const next = [...projectStages];
                      next[idx] = { ...next[idx], amount: e.target.value };
                      setProjectStages(next);
                    }}
                    placeholder="Amount"
                    className="w-28 h-[34px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-2.5 font-mono text-[13px] text-right text-[var(--text-primary)] outline-none"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => setProjectStages([...projectStages, { label: `Stage ${projectStages.length + 1}`, amount: '' }])}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                + Add milestone
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsCreateOpen(false)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
              Cancel
            </button>
            <button type="submit" className="btn btn--primary h-[32px] px-4 text-[12px]">
              Create stream
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Collect Payout (Supports Partial + Rollover) */}
      <Modal isOpen={!!collectTarget} onClose={() => setCollectTarget(null)} title={`Collect — ${collectTarget?.name || ''}`}>
        {collectTarget && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Amount received ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                value={collectAmount}
                onChange={e => setCollectAmount(e.target.value)}
                className="w-full h-[38px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-[15px] text-[var(--text-primary)] outline-none"
              />
              {collectTarget.mode === 'milestone' && (parseFloat(collectAmount) || 0) < collectTarget.expectedAmount + (collectTarget.pendingAmount || 0) && (
                <p className="text-[11.5px] text-[var(--status-warning-fg)]">
                  Partial payout: remaining{' '}
                  {formatMoney(
                    Math.max(0, collectTarget.expectedAmount + (collectTarget.pendingAmount || 0) - (parseFloat(collectAmount) || 0)),
                    currency
                  )}{' '}
                  will be tracked as pending.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Deposit to wallet</label>
              <GlassSelect
                value={collectWalletId}
                onChange={setCollectWalletId}
                searchable={false}
                options={data.wallets.map(w => ({ value: w.id, label: w.name }))}
              />
            </div>

            {collectTarget.mode === 'milestone' && (collectTarget.completedCount || 0) > (collectTarget.targetCount || 12) && (
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[13px] font-medium text-[var(--text-primary)] block">Roll over extra classes</span>
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    Carry {(collectTarget.completedCount || 0) - (collectTarget.targetCount || 12)} extra classes into next cycle
                  </span>
                </div>
                <ToggleSwitch checked={rolloverExtra} onChange={setRolloverExtra} />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCollectTarget(null)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
                Cancel
              </button>
              <button type="button" onClick={handleConfirmCollect} className="btn btn--primary h-[32px] px-4 text-[12px]">
                Confirm payout
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Close / Prorate Tuition Mid-Cycle */}
      <Modal isOpen={!!prorateTarget} onClose={() => setProrateTarget(null)} title={`Close & Prorate — ${prorateTarget?.name || ''}`}>
        {prorateTarget && (
          <div className="space-y-4">
            <p className="text-[13px] text-[var(--text-secondary)]">
              Settling at <span className="font-mono text-[var(--text-primary)]">{prorateTarget.completedCount || 0}/{prorateTarget.targetCount || 12}</span> classes. Enter the final prorated amount received (or 0 to archive without payment).
            </p>
            <div className="space-y-1.5">
              <label className="text-[13px] font-medium text-[var(--text-primary)]">Final settlement ({currency})</label>
              <input
                type="text"
                inputMode="decimal"
                value={prorateAmount}
                onChange={e => setProrateAmount(e.target.value)}
                className="w-full h-[38px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-[15px] text-[var(--text-primary)] outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setProrateTarget(null)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
                Cancel
              </button>
              <button type="button" onClick={handleConfirmProrate} className="btn btn--primary h-[32px] px-4 text-[12px]">
                Settle &amp; archive
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Log Project Expense */}
      <Modal isOpen={!!expenseTarget} onClose={() => setExpenseTarget(null)} title={`Project cost — ${expenseTarget?.name || ''}`}>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Expense amount ({currency})</label>
            <input
              type="text"
              inputMode="decimal"
              value={projectExpenseAmount}
              onChange={e => setProjectExpenseAmount(e.target.value)}
              placeholder="e.g. 500"
              className="w-full h-[38px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-[15px] text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Note</label>
            <input
              type="text"
              value={projectExpenseNote}
              onChange={e => setProjectExpenseNote(e.target.value)}
              placeholder="e.g. Domain, stock assets, printing..."
              className="w-full h-[36px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setExpenseTarget(null)} className="btn btn--outline h-[32px] px-3.5 text-[12px]">
              Cancel
            </button>
            <button type="button" onClick={handleLogProjectExpense} className="btn btn--primary h-[32px] px-4 text-[12px]">
              Log cost
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
