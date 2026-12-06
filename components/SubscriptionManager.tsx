import React, { useState, useMemo } from 'react';
import { AppData, Transaction, TransactionType, RecurringRule } from '../types';
import {
  Calendar,
  CheckCircle as CheckCircle2,
  Plus,
  WarningCircle as AlertCircle,
  TrendUp as TrendingUp,
  X,
  Trash as Trash2
} from '@phosphor-icons/react';
import { SpotifyIcon } from './shared/SpotifyIcon';
import { Haptics } from '../services/haptics';
import { Modal } from './shared/Modal';
import { CustomSelect } from './shared/CustomSelect';

interface SubscriptionManagerProps {
    data: AppData;
    updateData: (data: Partial<AppData>) => void;
    formatMoney: (val: number, sym: string) => string;
}

const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;

export const SubscriptionManager: React.FC<SubscriptionManagerProps> = ({ data, updateData, formatMoney }) => {
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [subName, setSubName] = useState('');
    const [subAmount, setSubAmount] = useState('');
    const [subFreq, setSubFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'>('MONTHLY');
    const [subAutoLog, setSubAutoLog] = useState(false);

    const advanceDueDate = (dateStr: string, freq: RecurringRule['frequency']): string => {
        const d = new Date(dateStr + 'T00:00:00');
        if (isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
        if (freq === 'DAILY') d.setDate(d.getDate() + 1);
        else if (freq === 'WEEKLY') d.setDate(d.getDate() + 7);
        else if (freq === 'MONTHLY') d.setMonth(d.getMonth() + 1);
        else if (freq === 'YEARLY') d.setFullYear(d.getFullYear() + 1);
        return d.toISOString().split('T')[0];
    };

    const todayIso = new Date().toISOString().split('T')[0];
    const dueRules = useMemo(
        () =>
            (data.recurringRules || []).filter(
                r => r.isActive && r.autoLog !== true && r.nextDueDate && r.nextDueDate <= todayIso
            ),
        [data.recurringRules, todayIso]
    );

    const handleConfirmDueRule = (rule: RecurringRule) => {
        const nowIso = new Date().toISOString();
        const newTx: Transaction = {
            id: `recurring_${rule.id}_${Date.now()}`,
            amount: rule.amount,
            type: rule.type,
            category: rule.category,
            date: nowIso,
            note: `[Recurring] ${rule.note || rule.name}`,
            walletId: rule.walletId || data.currentWalletId,
            isSubscription: true,
            updated_at: nowIso
        };
        const nextDue = advanceDueDate(rule.nextDueDate, rule.frequency);
        updateData({
            transactions: [newTx, ...data.transactions],
            recurringRules: data.recurringRules.map(r =>
                r.id === rule.id ? { ...r, nextDueDate: nextDue, updated_at: nowIso } : r
            )
        });
        Haptics.success();
    };

    const handleSkipDueRule = (rule: RecurringRule) => {
        const nextDue = advanceDueDate(rule.nextDueDate, rule.frequency);
        updateData({
            recurringRules: data.recurringRules.map(r =>
                r.id === rule.id ? { ...r, nextDueDate: nextDue, updated_at: new Date().toISOString() } : r
            )
        });
        Haptics.light();
    };
    
    // Logic to detect potential subscriptions from transactions
    const detectedSubscriptions = useMemo(() => {
        const potential: Record<string, Transaction[]> = {};
        
        (data.transactions || []).forEach(tx => {
            if (tx.type === TransactionType.EXPENSE && tx.note) {
                const key = `${tx.note.toLowerCase()}_${tx.amount}`;
                if (!potential[key]) potential[key] = [];
                potential[key].push(tx);
            }
        });

        return Object.entries(potential)
            .filter(([_, instances]) => instances.length >= 2)
            .map(([key, instances]) => {
                const sorted = instances.sort((a,b) => b.date.localeCompare(a.date));
                const lastDate = new Date(sorted[0].date);
                const isStale = (Date.now() - lastDate.getTime()) > (45 * 24 * 60 * 60 * 1000);
                return {
                    id: instances[0].id,
                    name: instances[0].note || 'Untitled Service',
                    amount: instances[0].amount,
                    frequency: 'Monthly',
                    instances: instances.length,
                    lastDate: sorted[0].date,
                    isStale,
                    isConfirmed: instances.some(tx => tx.isSubscription)
                };
            });
    }, [data.transactions]);

    const toggleSubscriptionStatus = (name: string, amount: number) => {
        const updatedTransactions = data.transactions.map(tx => {
            if (tx.note?.toLowerCase() === name.toLowerCase() && tx.amount === amount) {
                return { ...tx, isSubscription: !tx.isSubscription };
            }
            return tx;
        });
        updateData({ transactions: updatedTransactions });
        Haptics.success();
    };

    const registerRecurringRule = (name: string, amount: number, freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' = 'MONTHLY', autoLog: boolean = false) => {
        const newRule: RecurringRule = {
            id: crypto.randomUUID(),
            name,
            amount,
            type: TransactionType.EXPENSE,
            category: data.transactions.find(t => t.note?.toLowerCase() === name.toLowerCase())?.category || 'Bills & Utilities',
            frequency: freq,
            nextDueDate: new Date().toISOString().split('T')[0],
            walletId: data.currentWalletId,
            isActive: true,
            autoLog,
            note: name
        };
        updateData({ recurringRules: [...(data.recurringRules || []), newRule] });
        Haptics.success();
    };

    const handleManualAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (subName && subAmount) {
            registerRecurringRule(subName, parseFloat(subAmount), subFreq, subAutoLog);
            setSubName('');
            setSubAmount('');
            setSubAutoLog(false);
            setIsAddModalOpen(false);
        }
    };

    const deleteRule = (id: string) => {
        updateData({ recurringRules: data.recurringRules.filter(r => r.id !== id) });
    };

    const toggleRuleActive = (id: string) => {
        updateData({ 
            recurringRules: data.recurringRules.map(r => r.id === id ? { ...r, isActive: !r.isActive } : r) 
        });
    };

    const monthlyTotal = (data.recurringRules || [])
        .filter(r => r.isActive)
        .reduce((sum, r) => sum + (r.frequency === 'YEARLY' ? r.amount / 12 : r.amount), 0);

    const activeRules = data.recurringRules || [];
    const hasAnySubscriptions = activeRules.length > 0 || detectedSubscriptions.length > 0;

    return (
        <div className="w-full mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20 px-0.5 pt-0.5">
            
            {/* Cloudflare-Style Section Header Outside Card */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
                <div>
                    <h2 className="text-xl font-semibold text-[var(--text-primary)]">Subscriptions</h2>
                    <p className="text-sm text-[var(--text-secondary)] mt-0.5">Track active recurring services and auto-detected monthly subscriptions.</p>
                </div>
                <button
                    onClick={() => {
                        setSubName('');
                        setSubAmount('');
                        setIsAddModalOpen(true);
                    }}
                    className="btn btn--primary px-4 text-sm shrink-0 self-start sm:self-auto"
                >
                    <Plus size={15} strokeWidth={1.5} />
                    <span>Add subscription</span>
                </button>
            </div>

            {/* Due for One-Tap Confirmation (Confirmation-First Recurring Bills) */}
            {dueRules.length > 0 && (
                <div className="bg-[var(--bg-surface)] border border-[var(--status-warning-fg)]/40 rounded-[10px] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-[var(--status-warning-fg)]" />
                            <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                                Due for confirmation ({dueRules.length})
                            </h3>
                        </div>
                        <span className="text-[11.5px] text-[var(--text-muted)]">One-tap confirm to keep ledger accurate</span>
                    </div>
                    <div className="space-y-2">
                        {dueRules.map(rule => (
                            <div
                                key={rule.id}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-[8px] bg-[var(--bg-page)] border border-[var(--border-default)]"
                            >
                                <div className="min-w-0">
                                    <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">{rule.name}</div>
                                    <div className="text-[12px] text-[var(--text-muted)] font-mono">
                                        {formatMoney(rule.amount, data.settings.currencySymbol)} · Due {rule.nextDueDate} ({rule.frequency.toLowerCase()})
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleSkipDueRule(rule)}
                                        className="btn btn--outline h-[28px] px-2.5 text-[11.5px]"
                                    >
                                        Skip
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleConfirmDueRule(rule)}
                                        className="btn btn--primary h-[28px] px-3 text-[11.5px]"
                                    >
                                        Confirm &amp; Log
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Monthly Burn Rate Summary Card */}
            {hasAnySubscriptions && (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] px-6 py-5 rounded-[10px] flex items-center justify-between">
                    <div>
                        <p className="text-sm font-medium text-[var(--text-secondary)]">Monthly subscription burn</p>
                        <p className="text-2xl font-semibold text-[var(--text-primary)] mt-1">
                            {formatMoney(monthlyTotal, data.settings.currencySymbol)}
                        </p>
                    </div>
                    <div className="pill pill--accent text-[12px] py-1 px-3">
                        {activeRules.length} active service{activeRules.length === 1 ? '' : 's'}
                    </div>
                </div>
            )}

            {/* Active Subscriptions Grid */}
            {hasAnySubscriptions ? (
                <div className="space-y-6">
                    {/* Active Rules Section */}
                    {activeRules.length > 0 && (
                        <div className="space-y-2.5">
                            <h3 className="text-sm font-medium text-[var(--text-secondary)]">Configured subscriptions</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {activeRules.map(rule => (
                                    <div 
                                        key={rule.id} 
                                        className="bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] px-5 py-4 rounded-[10px] flex items-center justify-between group gap-2"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <SpotifyIcon size={20} strokeWidth={1.5} className={`shrink-0 ${rule.isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
                                            <div className="min-w-0">
                                                <h4 className="text-[14px] font-medium text-[var(--text-primary)] flex items-center gap-2 truncate">
                                                    <span className="truncate">{rule.name}</span>
                                                    {!rule.isActive && <span className="pill pill--warning text-[11px] py-0.5 px-2 shrink-0">Paused</span>}
                                                </h4>
                                                <p className="text-[13px] text-[var(--text-muted)] mt-0.5 truncate">
                                                    {formatMoney(rule.amount, data.settings.currencySymbol)} • {rule.frequency.toLowerCase()}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <button 
                                                onClick={() => toggleRuleActive(rule.id)}
                                                className={`btn btn--xs ${rule.isActive ? 'btn--secondary text-[var(--accent)]' : 'btn--outline text-[var(--text-muted)]'}`}
                                            >
                                                {rule.isActive ? 'Active' : 'Resume'}
                                            </button>
                                            <button 
                                                onClick={() => deleteRule(rule.id)}
                                                className="btn btn--ghost btn--icon-sm text-[var(--text-muted)] hover:text-red-400 opacity-0 group-hover:opacity-100"
                                                title="Delete subscription"
                                            >
                                                <Trash2 size={15} strokeWidth={1.5} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Auto-Detected Subscriptions Section */}
                    {detectedSubscriptions.length > 0 && (
                        <div className="space-y-2.5">
                            <h3 className="text-sm font-medium text-[var(--text-secondary)]">Auto-detected recurring charges</h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {detectedSubscriptions.map(sub => {
                                    const isAlreadyRegistered = activeRules.some(r => r.name.toLowerCase() === sub.name.toLowerCase() && r.amount === sub.amount);
                                    return (
                                        <div key={sub.id} className="bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] px-5 py-4 rounded-[10px] flex items-center justify-between group">
                                            <div className="flex items-center gap-3.5">
                                                <SpotifyIcon size={20} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                                                <div>
                                                    <h4 className="text-[14px] font-medium text-[var(--text-primary)]">{sub.name}</h4>
                                                    <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
                                                        {formatMoney(sub.amount, data.settings.currencySymbol)} • {sub.instances} billing occurrences
                                                    </p>
                                                </div>
                                            </div>
                                            {!isAlreadyRegistered && (
                                                <button 
                                                    onClick={() => registerRecurringRule(sub.name, sub.amount)}
                                                    className="btn btn--primary btn--sm shrink-0"
                                                >
                                                    Track Service
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                /* Centered Empty State Box */
                <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] px-8 py-12 text-center flex flex-col items-center justify-center my-4">
                    <SpotifyIcon size={32} strokeWidth={1.5} className="text-[var(--text-muted)] mb-3" />
                    <h3 className="text-base font-semibold text-[var(--text-primary)] mb-1">No active subscriptions</h3>
                    <p className="text-sm text-[var(--text-secondary)] max-w-sm mb-6 leading-relaxed">
                        Track your recurring software, streaming services, or monthly bills to prevent hidden subscription drift.
                    </p>
                    <button
                        onClick={() => {
                            setSubName('');
                            setSubAmount('');
                            setIsAddModalOpen(true);
                        }}
                        className="btn btn--primary px-4 text-sm"
                    >
                        <Plus size={15} strokeWidth={1.5} />
                        <span>Add subscription</span>
                    </button>
                </div>
            )}

            {/* --- MODAL: Add Subscription --- */}
            <Modal
                isOpen={isAddModalOpen}
                onClose={() => setIsAddModalOpen(false)}
                title="Add a Subscription"
            >
                <form onSubmit={handleManualAdd} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-[14px] font-medium text-[var(--text-primary)]">Service Name</label>
                        <input 
                            type="text" 
                            placeholder="e.g. Netflix, Spotify, AWS, Gym..." 
                            value={subName}
                            onChange={e => setSubName(e.target.value)}
                            className="w-full h-[36px] bg-[var(--field-bg)] rounded-[6px] px-3 text-[14px] text-[var(--text-primary)] border border-[var(--field-border)] outline-none"
                            required
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-[14px] font-medium text-[var(--text-primary)]">Recurring Amount ({data.settings.currencySymbol})</label>
                        <input 
                            type="number" 
                            placeholder="0.00" 
                            value={subAmount}
                            onChange={e => setSubAmount(e.target.value)}
                            className="w-full h-[36px] bg-[var(--field-bg)] rounded-[6px] px-3 text-[14px] text-[var(--text-primary)] border border-[var(--field-border)] outline-none font-mono"
                            required
                        />
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-[14px] font-medium text-[var(--text-primary)]">Billing Cycle</label>
                        <CustomSelect
                            value={subFreq}
                            onChange={val => setSubFreq(val as any)}
                            options={FREQUENCIES.map(f => ({
                                value: f,
                                label: f.charAt(0) + f.slice(1).toLowerCase()
                            }))}
                            size="md"
                        />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                        <div>
                            <span className="text-[13.5px] font-medium text-[var(--text-primary)] block">Auto-post silently</span>
                            <span className="text-[11.5px] text-[var(--text-muted)]">Off = prompts one-tap confirmation when due</span>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={subAutoLog}
                            onClick={() => setSubAutoLog(v => !v)}
                            className={`toggle-switch ${subAutoLog ? 'is-active' : ''}`}
                        >
                            <div className="toggle-switch-thumb" />
                        </button>
                    </div>

                    <div className="flex justify-end gap-2.5 pt-3">
                        <button
                            type="button"
                            onClick={() => setIsAddModalOpen(false)}
                            className="btn btn--outline px-4 text-sm"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={!subName || !subAmount}
                            className="btn btn--primary px-4 text-sm"
                        >
                            Add subscription
                        </button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
