import React, { useRef, useState } from 'react';
import {
  Eye,
  EyeSlash as EyeOff,
  Scales
} from '@phosphor-icons/react';
import { AppData, TransactionType, Wallet } from '../../types';
import { Haptics } from '../../services/haptics';
import { LedgerEngine } from '../../services/LedgerEngine';
import { LayerCard } from '../shared/LayerCard';
import { Modal } from '../shared/Modal';

interface BalanceHeroProps {
    balance: number;
    adjustedBalance: number;
    totalIncome: number;
    totalExpense: number;
    goalProgress: number;
    currentWallet?: Wallet;
    data: AppData;
    updateData: (d: Partial<AppData>) => void;
    formatMoney: (val: number, sym: string) => string;
    onAddTransactionRequest: (type: TransactionType) => void;
    refreshing: boolean;
    className?: string;
}

export const BalanceHero: React.FC<BalanceHeroProps> = ({
    balance,
    adjustedBalance,
    totalIncome,
    totalExpense,
    goalProgress,
    currentWallet,
    data,
    updateData,
    formatMoney,
    onAddTransactionRequest,
    refreshing,
    className
}) => {
    const walletSymbol = currentWallet?.currency || data.settings.currencySymbol;
    const lastTapRef = useRef<number>(0);
    const [isPocketCheckOpen, setIsPocketCheckOpen] = useState(false);
    const [actualInHand, setActualInHand] = useState('');

    const parsedActual = parseFloat(actualInHand);
    const pocketDelta = !isNaN(parsedActual) ? Math.round((parsedActual - balance) * 100) / 100 : 0;

    const handleApplyPocketCheck = () => {
        if (!currentWallet || isNaN(parsedActual)) return;
        const adjTx = LedgerEngine.buildPocketCheckTransaction(currentWallet.id, balance, parsedActual);
        if (adjTx) {
            updateData({ transactions: [adjTx, ...(data.transactions || [])] });
            Haptics.success();
        }
        setIsPocketCheckOpen(false);
        setActualInHand('');
    };

    const togglePrivacy = () => {
        Haptics.light();
        updateData({ settings: { ...data.settings, privacyMode: !data.settings.privacyMode } });
    };

    const handleCardClick = (e: React.MouseEvent) => {
        const now = Date.now();
        if (now - lastTapRef.current < 350) {
            // Double click / double tap detected
            togglePrivacy();
            lastTapRef.current = 0;
        } else {
            lastTapRef.current = now;
        }
    };

    return (
        <LayerCard 
            onClick={handleCardClick}
            onDoubleClick={togglePrivacy} 
            className={`w-full h-full min-h-[124px] sm:min-h-[168px] px-3.5 py-3 sm:px-5 sm:py-4 select-none cursor-pointer flex flex-col justify-between overflow-hidden text-[var(--text-primary)] ${className || ''}`}
        >
            {/* Top Row: Eyebrow + Live Dot + Privacy Toggle */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-[var(--status-success-fg)]" />
                    <span className="text-[12px] font-medium text-[var(--text-muted)]">
                        {currentWallet?.type === 'GOAL' ? 'Savings goal' : 'Total balance'}
                    </span>
                </div>
                <div className="flex items-center gap-1.5">
                    {currentWallet && currentWallet.type !== 'GOAL' && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                Haptics.light();
                                setActualInHand(String(Math.round(balance * 100) / 100));
                                setIsPocketCheckOpen(true);
                            }}
                            className="h-7 px-2 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Pocket Check — reconcile actual cash in hand"
                        >
                            <Scales size={13} strokeWidth={1.5} />
                            <span className="hidden sm:inline">Pocket Check</span>
                        </button>
                    )}
                    <button 
                        onClick={(e) => { e.stopPropagation(); updateData({ settings: { ...data.settings, privacyMode: !data.settings.privacyMode } }) }} 
                        className="w-7 h-7 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        title={data.settings.privacyMode ? "Show balance" : "Hide balance"}
                    >
                        {data.settings.privacyMode ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                </div>
            </div>

            {/* Center: Big Metric Readout (compact on phone, 30px on desktop) */}
            <div className="my-auto py-1.5 sm:py-2">
                <h1 className="text-[24px] sm:text-[30px] leading-tight font-semibold text-[var(--text-primary)] font-mono">
                    {!data.settings.privacyMode ? formatMoney(balance, walletSymbol) : '•••• ••••'}
                </h1>
            </div>

            {/* Bottom: Key-Value Sub-Readouts separated by a 1px hairline */}
            {currentWallet?.type !== 'GOAL' ? (
                <div className="pt-2.5 sm:pt-3 border-t border-[var(--border-default)] flex items-center justify-between text-[11.5px] sm:text-[12px]">
                    <div className="flex items-center gap-4 sm:gap-5">
                        <div 
                            onClick={(e) => { e.stopPropagation(); onAddTransactionRequest(TransactionType.INCOME); }}
                            className="cursor-pointer hover:opacity-80"
                        >
                            <span className="text-[11px] text-[var(--text-muted)] font-medium block">Income</span>
                            <span className="text-[13px] font-medium text-[var(--status-success-fg)] font-mono">
                                {!data.settings.privacyMode ? formatMoney(totalIncome, walletSymbol) : '•••'}
                            </span>
                        </div>
                        <div 
                            onClick={(e) => { e.stopPropagation(); onAddTransactionRequest(TransactionType.EXPENSE); }}
                            className="cursor-pointer hover:opacity-80"
                        >
                            <span className="text-[11px] text-[var(--text-muted)] font-medium block">Expense</span>
                            <span className="text-[13px] font-medium text-[var(--status-error-fg)] font-mono">
                                {!data.settings.privacyMode ? formatMoney(totalExpense, walletSymbol) : '•••'}
                            </span>
                        </div>
                    </div>
                    <div className="text-right">
                        <span className="text-[11px] text-[var(--text-muted)] font-medium block">Available</span>
                        <span className="text-[13px] font-medium text-[var(--text-primary)] font-mono">
                            {formatMoney(adjustedBalance, walletSymbol)}
                        </span>
                    </div>
                </div>
            ) : (
                <div className="pt-3 border-t border-[var(--border-default)]">
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-2 font-medium">
                        <span>{Math.round(goalProgress)}% saved</span>
                        <span className="font-mono">Target: {formatMoney(currentWallet.targetAmount || 0, walletSymbol)}</span>
                    </div>
                    <div className="h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden border border-[var(--border-default)]">
                        <div 
                            className="h-full bg-[var(--accent-solid)] rounded-full" 
                            style={{ width: `${Math.min(100, goalProgress)}%` }} 
                        />
                    </div>
                </div>
            )}

            <Modal
                isOpen={isPocketCheckOpen}
                onClose={() => setIsPocketCheckOpen(false)}
                title={`Pocket Check — ${currentWallet?.name || 'Wallet'}`}
            >
                <div className="space-y-4" onClick={e => e.stopPropagation()}>
                    <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                        Enter the exact balance you currently have in hand. Any difference is logged as a single <span className="font-mono text-[var(--text-primary)]">Unaccounted</span> adjustment so your food and transport stats stay accurate.
                    </p>
                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[13px]">
                        <span className="text-[var(--text-secondary)]">Ledger balance</span>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">{formatMoney(balance, walletSymbol)}</span>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[13px] font-medium text-[var(--text-primary)]">Actual cash / balance ({walletSymbol})</label>
                        <input
                            type="text"
                            inputMode="decimal"
                            value={actualInHand}
                            onChange={e => setActualInHand(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleApplyPocketCheck()}
                            autoFocus
                            className="w-full h-[40px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[6px] px-3 font-mono text-[15px] text-[var(--text-primary)] outline-none"
                        />
                    </div>
                    {!isNaN(parsedActual) && Math.abs(pocketDelta) >= 0.01 && (
                        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12.5px]">
                            <span className="text-[var(--text-secondary)]">
                                {pocketDelta < 0 ? 'Cash drift (Unaccounted expense)' : 'Surplus found (Unaccounted income)'}
                            </span>
                            <span className={`font-mono font-semibold ${pocketDelta < 0 ? 'text-[var(--status-error-fg)]' : 'text-[var(--status-success-fg)]'}`}>
                                {pocketDelta < 0 ? `-${formatMoney(Math.abs(pocketDelta), walletSymbol)}` : `+${formatMoney(pocketDelta, walletSymbol)}`}
                            </span>
                        </div>
                    )}
                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => setIsPocketCheckOpen(false)}
                            className="btn btn--outline h-[32px] px-3.5 text-[12px]"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleApplyPocketCheck}
                            disabled={isNaN(parsedActual) || Math.abs(pocketDelta) < 0.01}
                            className="btn btn--primary h-[32px] px-4 text-[12px]"
                        >
                            Reconcile balance
                        </button>
                    </div>
                </div>
            </Modal>
        </LayerCard>
    );
};
