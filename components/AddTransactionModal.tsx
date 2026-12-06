import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Info,
  Wallet as WalletIcon,
  ArrowRight,
  EyeSlash as EyeOff,
  FloppyDisk as Save,
  Check,
  PlusCircle,
  Trash as Trash2,
  Flag,
  Tag as TagIcon,
  Plus
} from '@phosphor-icons/react';
import { TransactionType, Category, CategoryItem, AppData, Wallet, Transaction, BudgetEvent, EVENT_CATEGORIES } from '../types';
import { Haptics } from '../services/haptics';
import { ExchangeRateService, LiveRateTable, SUPPORTED_CURRENCIES } from '../services/ExchangeRateService';
import { inferCategoryFromNote } from '../utils/quickLogParser';
import { LedgerEngine } from '../services/LedgerEngine';
import { GlassDateInput, GlassSelect } from './shared/CommonUI';
import { CustomSelect } from './shared/CustomSelect';
import { CategoryIcon } from './shared/CategoryIcon';
import { BottomSheet } from './shared/BottomSheet';

interface AddTransactionModalProps {
    isOpen: boolean;
    onClose: () => void;
    onAdd: (transaction: Omit<Transaction, 'id'>, isTemplate?: boolean, templateName?: string) => void;
    onAddBatch?: (transactions: Transaction[]) => void;
    onTransfer?: (amount: number, fromId: string, toId: string, note: string, dateStr: string, fee?: number) => void;
    data: AppData;
    initialType?: TransactionType;
    initialCategory?: string;
    initialEventId?: string;
    editingTransaction?: Transaction | null;
    onEdit?: (transaction: Transaction) => void;
    onCreateEvent?: (event: BudgetEvent) => void;
    [key: string]: any;
}

const STARTER_HABIT_TAGS = ['date', 'commute', 'delivery', 'social', 'coffee', 'trip'];

export const AddTransactionModal: React.FC<AddTransactionModalProps> = ({ 
    isOpen, 
    onClose, 
    onAdd, 
    onAddBatch,
    onTransfer,
    data,
    initialType = TransactionType.EXPENSE,
    initialCategory,
    initialEventId,
    editingTransaction,
    onEdit,
    onCreateEvent
}) => {
    const isEditing = !!editingTransaction;
    const activeWallet = (data.wallets || []).find((w: Wallet) => w.id === data.currentWalletId);
    const walletCurrency = ExchangeRateService.normalizeSymbol(activeWallet?.currency || data.settings.currencySymbol);
    const [type, setType] = useState<TransactionType>(initialType);
    const [amount, setAmount] = useState('');
    const [txCurrency, setTxCurrency] = useState<string>(walletCurrency);
    const [liveRateTable, setLiveRateTable] = useState<LiveRateTable>(() => ExchangeRateService.getCachedRateTable());
    const [category, setCategory] = useState<string>(initialCategory || Category.LUNCH);
    const [note, setNote] = useState('');
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [toWalletId, setToWalletId] = useState<string>('');
    const [transferFee, setTransferFee] = useState<string>('');
    const [isPrivate, setIsPrivate] = useState(false);
    const [isOutlier, setIsOutlier] = useState(false);
    const [isRefund, setIsRefund] = useState(false);
    const [isSplitSource, setIsSplitSource] = useState(false);
    const [walletSplits, setWalletSplits] = useState<Array<{ walletId: string; amount: string }>>([]);
    const [eventId, setEventId] = useState<string>('');
    const [lenderName, setLenderName] = useState('');
    const [tags, setTags] = useState<string[]>([]);
    const [tagInput, setTagInput] = useState('');
    const [hasManuallyPickedCategory, setHasManuallyPickedCategory] = useState(false);

    // Inline Quick Event Creator state
    const [isCreatingEvent, setIsCreatingEvent] = useState(false);
    const [newEventName, setNewEventName] = useState('');
    const [newEventCategory, setNewEventCategory] = useState<string>(EVENT_CATEGORIES[1] || 'Date & Outing');

    // Compute suggested habit tags from history + defaults
    const suggestedTags = useMemo(() => {
        const counts: Record<string, number> = {};
        (data.transactions || []).forEach(t => {
            (t.tags || []).forEach(tg => {
                const clean = tg.trim().toLowerCase();
                if (clean) counts[clean] = (counts[clean] || 0) + 1;
            });
        });
        const fromHistory = Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .map(([tg]) => tg);
        const merged = [...fromHistory];
        for (const starter of STARTER_HABIT_TAGS) {
            if (!merged.includes(starter)) merged.push(starter);
        }
        return merged.filter(tg => !tags.includes(tg)).slice(0, 6);
    }, [data.transactions, tags]);

    const addTagValue = (raw: string) => {
        const clean = raw.replace(/^#+/, '').trim().toLowerCase();
        if (!clean) return;
        if (!tags.includes(clean)) {
            setTags(prev => [...prev, clean]);
        }
        setTagInput('');
    };

    const removeTagValue = (target: string) => {
        setTags(prev => prev.filter(t => t !== target));
    };

    const handleQuickCreateEvent = () => {
        const trimmed = newEventName.trim();
        if (!trimmed || !onCreateEvent) return;
        Haptics.light();
        const created: BudgetEvent = {
            id: `ev_${crypto.randomUUID()}`,
            name: trimmed,
            category: newEventCategory,
            startDate: date || new Date().toISOString().split('T')[0],
            excludeFromBaseline: true,
            isActive: false,
            updated_at: new Date().toISOString()
        };
        onCreateEvent(created);
        setEventId(created.id);
        setNewEventName('');
        setIsCreatingEvent(false);
    };
    
    // Template & Split States
    const [isTemplate, setIsTemplate] = useState(false);
    const [templateName, setTemplateName] = useState('');
    const [isSplit, setIsSplit] = useState(false);
    const [splits, setSplits] = useState<{ category: string; amount: string; note: string }[]>([
        { category: Category.LUNCH, amount: '', note: '' },
        { category: Category.SHOPPING, amount: '', note: '' }
    ]);

    // Drag-to-scroll & wheel scroll for category pills on PC
    const categoryScrollRef = useRef<HTMLDivElement>(null);
    const [isMouseDown, setIsMouseDown] = useState(false);
    const [startX, setStartX] = useState(0);
    const [scrollLeft, setScrollLeft] = useState(0);

    const handleMouseDown = (e: React.MouseEvent) => {
        if (!categoryScrollRef.current) return;
        setIsMouseDown(true);
        setStartX(e.pageX - categoryScrollRef.current.offsetLeft);
        setScrollLeft(categoryScrollRef.current.scrollLeft);
    };

    const handleMouseLeaveOrUp = () => {
        setIsMouseDown(false);
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (!isMouseDown || !categoryScrollRef.current) return;
        e.preventDefault();
        const x = e.pageX - categoryScrollRef.current.offsetLeft;
        const walk = (x - startX) * 1.5;
        categoryScrollRef.current.scrollLeft = scrollLeft - walk;
    };

    const handleWheel = (e: React.WheelEvent) => {
        if (categoryScrollRef.current) {
            categoryScrollRef.current.scrollLeft += e.deltaY;
        }
    };

    useEffect(() => {
        if (!isOpen) return;
        ExchangeRateService.getLiveRateTable().then(setLiveRateTable).catch(() => {});
        setTxCurrency(walletCurrency);
        if (editingTransaction) {
            setType(editingTransaction.type);
            setAmount(editingTransaction.amount.toString());
            setCategory(editingTransaction.category);
            setNote(editingTransaction.note || '');
            setDate(editingTransaction.date ? editingTransaction.date.split('T')[0] : new Date().toISOString().split('T')[0]);
            setToWalletId(editingTransaction.toWalletId || '');
            setTransferFee(editingTransaction.transferFee ? String(editingTransaction.transferFee) : '');
            setIsPrivate(editingTransaction.isPrivate || false);
            setIsOutlier(editingTransaction.isOutlier || false);
            setIsRefund(editingTransaction.isRefund || false);
            setIsSplitSource(false);
            setEventId(editingTransaction.eventId || '');
            setTags(editingTransaction.tags || []);
            setTagInput('');
            setHasManuallyPickedCategory(true);
            setIsCreatingEvent(false);
        } else {
            setType(initialType);
            setHasManuallyPickedCategory(Boolean(initialCategory));
            if (initialCategory) setCategory(initialCategory);
            else {
                const cats = (data.categories || []).filter((c: CategoryItem) => {
                    if (c.type !== initialType) return false;
                    if (initialType === TransactionType.EXPENSE && (c.name === Category.TRANSFER || c.name === 'Transfer')) return false;
                    return true;
                });
                if (cats.length > 0) {
                    if (initialType === TransactionType.EXPENSE) {
                        // Smart default: most frequent recent expense category, else time-of-day meal
                        const recentCounts: Record<string, number> = {};
                        (data.transactions || [])
                            .filter(t => t.walletId === data.currentWalletId && t.type === TransactionType.EXPENSE)
                            .slice(0, 30)
                            .forEach(t => {
                                if (cats.some(c => c.name === t.category)) {
                                    recentCounts[t.category] = (recentCounts[t.category] || 0) + 1;
                                }
                            });
                        const topRecent = Object.entries(recentCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
                        if (topRecent) {
                            setCategory(topRecent);
                        } else {
                            const hour = new Date().getHours();
                            const timeCat =
                                hour >= 5 && hour < 11 ? Category.BREAKFAST :
                                hour >= 11 && hour < 16 ? Category.LUNCH :
                                hour >= 16 && hour < 21 ? Category.DINNER :
                                Category.SNACKS;
                            setCategory(cats.some(c => c.name === timeCat) ? timeCat : cats[0].name);
                        }
                    } else {
                        setCategory(cats[0].name);
                    }
                }
            }
            setAmount('');
            setNote('');
            setDate(new Date().toISOString().split('T')[0]);
            const otherWallets = (data.wallets || []).filter((w: Wallet) => w.id !== data.currentWalletId);
            if (otherWallets.length > 0) setToWalletId(otherWallets[0].id);
            setTransferFee('');
            setIsPrivate(false);
            setIsOutlier(false);
            setIsRefund(false);
            setIsSplitSource(false);
            setWalletSplits(
                (data.wallets || []).length >= 2
                    ? [
                        { walletId: data.currentWalletId, amount: '' },
                        { walletId: otherWallets[0]?.id || data.currentWalletId, amount: '' }
                      ]
                    : []
            );
            const activeEv = (data.events || []).find(e => e.isActive);
            setEventId(
                initialType === TransactionType.EXPENSE
                    ? (initialEventId || activeEv?.id || '')
                    : ''
            );
            setLenderName('');
            setTags([]);
            setTagInput('');
            setIsCreatingEvent(false);
            setNewEventName('');
            setIsTemplate(false);
            setTemplateName('');
            setIsSplit(false);
        }
        // Intentionally omit `data` so creating an event inline never wipes in-progress form fields
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, editingTransaction, initialType, initialCategory, initialEventId]);

    useEffect(() => {
        if (!isEditing && !initialCategory) {
            const cats = (data.categories || []).filter((c: CategoryItem) => {
                if (c.type !== type) return false;
                if (type === TransactionType.EXPENSE && (c.name === Category.TRANSFER || c.name === 'Transfer')) return false;
                return true;
            });
            if (cats.length > 0 && !cats.some((c: CategoryItem) => c.name === category)) {
                setCategory(cats[0].name);
            }
        }
    }, [type, data.categories, isEditing, initialCategory]);

    // Auto-focus amount input only on fine-pointer desktop devices to avoid mobile keyboard jump during sheet open
    const amountInputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (!isOpen) return;
        const isFinePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
        if (isFinePointer) {
            requestAnimationFrame(() => amountInputRef.current?.focus());
        }
    }, [isOpen]);

    // Filter out Transfer from Expense Categories
    const availableCategories = (data.categories || []).filter((c: CategoryItem) => {
        if (c.type !== type) return false;
        if (type === TransactionType.EXPENSE && (c.name === Category.TRANSFER || c.name === 'Transfer')) return false;
        return true;
    });

    const otherWallets = (data.wallets || []).filter((w: Wallet) => w.id !== data.currentWalletId);

    const handleSave = async () => {
        const isSplitWalletMode = !isEditing && type === TransactionType.EXPENSE && isSplitSource && walletSplits.length > 0;
        const splitWalletTotal = walletSplits.reduce((s, w) => s + (parseFloat(w.amount) || 0), 0);
        const numAmount = isSplitWalletMode ? splitWalletTotal : parseFloat(amount);
        if (isNaN(numAmount) || numAmount <= 0) return;

        Haptics.light();

        const txCode = ExchangeRateService.normalizeCode(txCurrency);
        const walletCode = ExchangeRateService.normalizeCode(walletCurrency);
        let rateTable = liveRateTable;
        if (txCode !== walletCode) {
            rateTable = await ExchangeRateService.getLiveRateTable().catch(() => liveRateTable);
        }
        const toWalletAmount = (raw: number) =>
            txCode === walletCode
                ? raw
                : ExchangeRateService.convertAmountSync(raw, txCode, walletCode, rateTable.rates);

        const finalAmount = toWalletAmount(numAmount);
        const fxTag = txCode !== walletCode ? ` (${txCurrency}${numAmount})` : '';
        const pendingTag = tagInput.replace(/^#+/, '').trim().toLowerCase();
        const finalTags = pendingTag && !tags.includes(pendingTag) ? [...tags, pendingTag] : tags;

        if (isEditing && editingTransaction && onEdit) {
            onEdit({
                ...editingTransaction,
                amount: finalAmount,
                type,
                category: type === TransactionType.TRANSFER ? Category.TRANSFER : category,
                note: note ? `${note}${fxTag}` : fxTag.trim(),
                date: new Date(date).toISOString(),
                toWalletId: type === TransactionType.TRANSFER ? toWalletId : undefined,
                eventId: type === TransactionType.EXPENSE ? (eventId || undefined) : undefined,
                tags: finalTags.length > 0 ? finalTags : undefined,
                isPrivate,
                isOutlier: type === TransactionType.EXPENSE ? isOutlier : undefined,
                isRefund: type === TransactionType.EXPENSE ? isRefund : undefined
            });
        } else if (type === TransactionType.TRANSFER && onTransfer && toWalletId) {
            const parsedFee = parseFloat(transferFee);
            const finalFee = !isNaN(parsedFee) && parsedFee > 0 ? toWalletAmount(parsedFee) : 0;
            onTransfer(finalAmount, data.currentWalletId, toWalletId, note, date, finalFee);
        } else if (isSplitWalletMode) {
            const built = LedgerEngine.buildSplitSourceTransactions({
                sources: walletSplits
                    .map(ws => ({ walletId: ws.walletId, amount: toWalletAmount(parseFloat(ws.amount) || 0) }))
                    .filter(ws => ws.walletId && ws.amount > 0),
                category,
                dateIso: new Date(date).toISOString(),
                note: note ? `${note}${fxTag}` : fxTag.trim(),
                eventId: eventId || undefined,
                tags: finalTags.length > 0 ? finalTags : undefined,
                isPrivate,
                isOutlier,
                isRefund
            });
            if (built.length > 0) {
                if (onAddBatch) {
                    onAddBatch(built);
                } else {
                    built.forEach(tx => onAdd(tx));
                }
            }
        } else {
            if (isSplit && type !== TransactionType.TRANSFER) {
                const splitTxs: Transaction[] = [];
                splits.forEach(s => {
                    const splitAmt = parseFloat(s.amount);
                    if (!isNaN(splitAmt) && splitAmt > 0) {
                        splitTxs.push({
                            id: `tx_${crypto.randomUUID()}`,
                            amount: toWalletAmount(splitAmt),
                            type,
                            category: s.category,
                            note: s.note ? `${note ? note + ' - ' : ''}${s.note}` : note,
                            date: new Date(date).toISOString(),
                            walletId: data.currentWalletId,
                            eventId: type === TransactionType.EXPENSE ? (eventId || '') : undefined,
                            tags: finalTags.length > 0 ? finalTags : undefined,
                            isPrivate,
                            isOutlier: type === TransactionType.EXPENSE ? isOutlier : undefined,
                            isRefund: type === TransactionType.EXPENSE ? isRefund : undefined
                        });
                    }
                });
                if (splitTxs.length > 0) {
                    if (onAddBatch) {
                        onAddBatch(splitTxs);
                    } else {
                        splitTxs.forEach(tx => onAdd(tx));
                    }
                }
            } else {
                const baseNote = (type === TransactionType.INCOME && category === Category.LOAN && lenderName)
                    ? `${note ? note + ' | ' : ''}Lender: ${lenderName}`
                    : note;
                onAdd(
                    {
                        amount: finalAmount,
                        type,
                        category: type === TransactionType.TRANSFER ? Category.TRANSFER : category,
                        note: baseNote ? `${baseNote}${fxTag}` : fxTag.trim(),
                        date: new Date(date).toISOString(),
                        walletId: data.currentWalletId,
                        toWalletId: type === TransactionType.TRANSFER ? toWalletId : undefined,
                        eventId: type === TransactionType.EXPENSE ? (eventId || '') : undefined,
                        tags: finalTags.length > 0 ? finalTags : undefined,
                        isPrivate,
                        isOutlier: type === TransactionType.EXPENSE ? isOutlier : undefined,
                        isRefund: type === TransactionType.EXPENSE ? isRefund : undefined
                    },
                    isTemplate,
                    templateName || `${category} Preset`
                );
            }
        }
        onClose();
    };

    const addSplit = () => {
        setSplits([...splits, { category: availableCategories[0]?.name || Category.OTHER, amount: '', note: '' }]);
    };

    const removeSplit = (index: number) => {
        setSplits(splits.filter((_, i) => i !== index));
    };

    const updateSplit = (index: number, field: 'category' | 'amount' | 'note', value: string) => {
        const updated = [...splits];
        updated[index][field] = value;
        setSplits(updated);
    };

    return (
        <BottomSheet
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy="add-tx-modal-title"
            maxWidthClass="max-w-[460px]"
            desktopCentered={true}
            zIndexClass="z-[var(--z-modal,600)]"
        >
            {/* Header: Title, Close, and Responsive Type Switcher */}
            <div className="flex-none px-5 sm:px-6 pt-1 sm:pt-5 pb-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <h3 id="add-tx-modal-title" className="text-base font-semibold text-[var(--text-primary)]">
                        {isEditing ? 'Edit transaction' : 'Add transaction'}
                    </h3>

                    <div className="flex items-center gap-2">
                        {/* Desktop inline segmented type pills */}
                        <div className="hidden sm:inline-flex tabs">
                            {[TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.TRANSFER].map(t => (
                                <button 
                                    key={t} 
                                    type="button"
                                    onPointerDown={() => Haptics.selection()}
                                    onClick={() => {
                                        if (!isEditing) setType(t);
                                    }}
                                    disabled={isEditing && t !== type}
                                    className={`tab h-[24px] px-2.5 text-[11.5px] font-medium leading-none ${type === t ? 'is-active' : ''} ${isEditing && t !== type ? 'opacity-30' : ''}`}
                                >
                                    {t === TransactionType.EXPENSE ? 'Expense' : t === TransactionType.INCOME ? 'Income' : 'Transfer'}
                                </button>
                            ))}
                        </div>

                        <button 
                            type="button"
                            onPointerDown={() => Haptics.light()}
                            onClick={onClose} 
                            className="w-10 h-10 sm:w-8 sm:h-8 rounded-[8px] sm:rounded-[6px] border border-[var(--border-default)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-subtle)] transition-transform duration-100 ease-out cursor-pointer shrink-0"
                            aria-label="Close"
                        >
                            <X size={16} strokeWidth={1.5} />
                        </button>
                    </div>
                </div>

                {/* Mobile full-width 40px segmented type switcher */}
                <div className="sm:hidden tabs w-full grid grid-cols-3">
                    {[TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.TRANSFER].map(t => (
                        <button 
                            key={t} 
                            type="button"
                            onPointerDown={() => Haptics.selection()}
                            onClick={() => {
                                if (!isEditing) setType(t);
                            }}
                            disabled={isEditing && t !== type}
                            className={`tab !h-[36px] w-full text-[13px] font-medium leading-none ${type === t ? 'is-active' : ''} ${isEditing && t !== type ? 'opacity-30' : ''}`}
                        >
                            {t === TransactionType.EXPENSE ? 'Expense' : t === TransactionType.INCOME ? 'Income' : 'Transfer'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Form Fields: Single isolated scroll container (eliminates nested 60vh scroll trap) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-5 sm:px-6 pb-3 space-y-4">

                    {/* Amount Field */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <label className="text-sm font-medium text-[var(--text-primary)]">
                                Amount ({txCurrency})
                            </label>
                            <CustomSelect
                                value={txCurrency}
                                onChange={(val) => setTxCurrency(val)}
                                options={SUPPORTED_CURRENCIES.map(c => ({
                                    value: c.symbol,
                                    label: `${c.code} (${c.symbol})`
                                }))}
                                size="sm"
                                className="w-[122px]"
                            />
                        </div>
                        <input 
                            ref={amountInputRef}
                            type="text" 
                            inputMode="decimal" 
                            enterKeyHint="done"
                            value={amount} 
                            onChange={e => setAmount(e.target.value)} 
                            onKeyDown={e => e.key === 'Enter' && handleSave()}
                            className="w-full h-[48px] bg-[var(--field-bg)] border border-[var(--field-border)] rounded-[8px] px-4 font-mono text-2xl font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                        />
                        {ExchangeRateService.normalizeCode(txCurrency) !== ExchangeRateService.normalizeCode(walletCurrency) && (
                            <p className="text-[12px] font-mono text-[var(--text-secondary)] flex items-center justify-between gap-2 pt-0.5">
                                <span>
                                    1 {ExchangeRateService.normalizeCode(txCurrency)} ={' '}
                                    {ExchangeRateService.getRateFromTable(txCurrency, walletCurrency, liveRateTable.rates).toFixed(2)}{' '}
                                    {ExchangeRateService.normalizeCode(walletCurrency)}
                                </span>
                                {parseFloat(amount) > 0 && (
                                    <span className="text-[var(--text-primary)]">
                                        ≈ {walletCurrency}
                                        {ExchangeRateService.convertAmountSync(
                                            parseFloat(amount),
                                            txCurrency,
                                            walletCurrency,
                                            liveRateTable.rates
                                        ).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                    </span>
                                )}
                            </p>
                        )}
                    </div>

                    {/* Annotation & Date Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-7 space-y-1.5">
                            <label className="text-sm font-medium text-[var(--text-primary)]">Note / annotation</label>
                            <input 
                                type="text" 
                                placeholder="e.g. Uber home, coffee, dinner..." 
                                value={note} 
                                onChange={e => {
                                    const val = e.target.value;
                                    setNote(val);
                                    if (!isEditing && !hasManuallyPickedCategory && type !== TransactionType.TRANSFER) {
                                        const inferred = inferCategoryFromNote(val, type, data);
                                        if (inferred && availableCategories.some(c => c.name === inferred)) {
                                            setCategory(inferred);
                                        }
                                    }
                                }} 
                                className="w-full h-[38px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[8px] px-3 text-sm text-[var(--text-primary)] outline-none"
                            />
                        </div>
                        <div className="sm:col-span-5 space-y-1.5">
                            <label className="text-sm font-medium text-[var(--text-primary)]">Date</label>
                            <GlassDateInput value={date} onChange={setDate} />
                        </div>
                    </div>

                    {/* Destination Vault + MFS Fee (If Transfer) */}
                    {type === TransactionType.TRANSFER && (
                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <label className="text-sm font-medium text-[var(--text-primary)]">Destination wallet</label>
                                <GlassSelect 
                                    value={toWalletId} 
                                    onChange={setToWalletId} 
                                    options={data.wallets.filter((w: Wallet) => w.id !== data.currentWalletId).map((w: Wallet) => ({ 
                                        label: w.name, 
                                        value: w.id,
                                        icon: <WalletIcon size={14} className="text-[var(--text-muted)]" />
                                    }))} 
                                    placeholder="Select target wallet..."
                                />
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <label className="text-sm font-medium text-[var(--text-primary)]">MFS / Transfer fee ({txCurrency})</label>
                                    <span className="text-[11px] text-[var(--text-muted)]">Auto-logged to MFS Fees</span>
                                </div>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0 (e.g. bKash cash-out charge)"
                                    value={transferFee}
                                    onChange={e => setTransferFee(e.target.value)}
                                    className="w-full h-[38px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[8px] px-3 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                                />
                            </div>
                        </div>
                    )}

                    {/* Split-Source Payment across 2+ Wallets (Expense only) */}
                    {!isEditing && type === TransactionType.EXPENSE && (data.wallets || []).length >= 2 && (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-[var(--text-primary)]">Payment source</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        Haptics.light();
                                        const next = !isSplitSource;
                                        setIsSplitSource(next);
                                        if (next) setIsSplit(false);
                                    }}
                                    className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                                >
                                    {isSplitSource ? 'Single wallet' : 'Split across wallets'}
                                </button>
                            </div>
                            {isSplitSource && (
                                <div className="space-y-2 p-3 rounded-[8px] bg-[var(--bg-subtle)]/50 border border-[var(--border-default)]">
                                    {walletSplits.map((ws, idx) => (
                                        <div key={idx} className="flex items-center gap-2">
                                            <div className="flex-1">
                                                <GlassSelect
                                                    value={ws.walletId}
                                                    onChange={val => {
                                                        const next = [...walletSplits];
                                                        next[idx] = { ...next[idx], walletId: val };
                                                        setWalletSplits(next);
                                                    }}
                                                    searchable={false}
                                                    options={(data.wallets || []).map(w => ({
                                                        value: w.id,
                                                        label: w.name,
                                                        icon: <WalletIcon size={14} className="text-[var(--text-muted)]" />
                                                    }))}
                                                />
                                            </div>
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                placeholder="0"
                                                value={ws.amount}
                                                onChange={e => {
                                                    const next = [...walletSplits];
                                                    next[idx] = { ...next[idx], amount: e.target.value };
                                                    setWalletSplits(next);
                                                }}
                                                className="w-24 h-[34px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[6px] px-2.5 text-[12px] font-mono text-[var(--text-primary)] text-right outline-none"
                                            />
                                            {walletSplits.length > 2 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setWalletSplits(walletSplits.filter((_, i) => i !== idx))}
                                                    className="btn btn--ghost btn--icon-sm text-red-400"
                                                >
                                                    <Trash2 size={14} strokeWidth={1.5} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    <div className="flex items-center justify-between pt-1">
                                        <button
                                            type="button"
                                            onClick={() => setWalletSplits([...walletSplits, { walletId: data.wallets[0]?.id || '', amount: '' }])}
                                            className="text-[11.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                                        >
                                            + Add wallet
                                        </button>
                                        <span className="text-[11.5px] font-mono text-[var(--text-secondary)]">
                                            Total: {txCurrency}{walletSplits.reduce((s, w) => s + (parseFloat(w.amount) || 0), 0).toLocaleString()}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Category Selector (If not transfer) */}
                    {type !== TransactionType.TRANSFER && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-sm font-medium text-[var(--text-primary)]">Category</label>
                                {type === TransactionType.EXPENSE && (
                                    <button 
                                        type="button"
                                        onClick={() => setIsSplit(!isSplit)}
                                        className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                                    >
                                        {isSplit ? 'Single category' : 'Split category'}
                                    </button>
                                )}
                            </div>

                            {!isSplit ? (
                                <GlassSelect 
                                    value={category} 
                                    onChange={(val) => {
                                        setCategory(val);
                                        setHasManuallyPickedCategory(true);
                                    }} 
                                    options={data.categories.filter((c: CategoryItem) => c.type === type).map((c: CategoryItem) => ({ 
                                        label: c.name, 
                                        value: c.name,
                                        icon: <CategoryIcon category={c.name} color={c.color} size={15} strokeWidth={1.5} />
                                    }))}
                                />
                            ) : (
                                <div className="space-y-2 pt-1">
                                    {splits.map((s, idx) => (
                                        <div key={idx} className="flex items-center gap-2">
                                            <div className="flex-1">
                                                <GlassSelect
                                                    value={s.category}
                                                    onChange={val => updateSplit(idx, 'category', val)}
                                                    options={data.categories.filter((c: CategoryItem) => c.type === type).map((c: CategoryItem) => ({ 
                                                        label: c.name, 
                                                        value: c.name,
                                                        icon: <CategoryIcon category={c.name} color={c.color} size={15} strokeWidth={1.5} />
                                                    }))}
                                                />
                                            </div>
                                            <input
                                                type="number"
                                                placeholder="0.00"
                                                value={s.amount}
                                                onChange={e => updateSplit(idx, 'amount', e.target.value)}
                                                className="w-24 h-[34px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[6px] px-2.5 text-[12px] font-mono text-[var(--text-primary)] text-right outline-none"
                                            />
                                            {splits.length > 1 && (
                                                <button type="button" onClick={() => removeSplit(idx)} className="btn btn--ghost btn--icon-sm text-red-400">
                                                    <Trash2 size={14} strokeWidth={1.5} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    <button 
                                        type="button"
                                        onClick={addSplit}
                                        className="text-[12px] font-medium text-[var(--accent)] hover:underline pt-1 block"
                                    >
                                        + Add Split Category
                                    </button>
                                </div>
                            )}

                            {/* Loan Source Lender Field */}
                            {type === TransactionType.INCOME && category === Category.LOAN && !isEditing && (
                                <div className="pt-2 space-y-1">
                                    <label className="text-[12px] font-medium text-amber-400">Lender Name</label>
                                    <input 
                                        type="text" 
                                        placeholder="Lender identity..." 
                                        value={lenderName} 
                                        onChange={e => setLenderName(e.target.value)}
                                        className="w-full h-[36px] bg-[var(--bg-subtle)] border border-amber-500/30 text-amber-400 placeholder:text-amber-400/40 text-[13px] px-3 rounded-[6px] outline-none"
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* Event / Occasion Selector (Always available for expenses, with inline + New creator) */}
                    {type === TransactionType.EXPENSE && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-sm font-medium text-[var(--text-primary)]">Event / Occasion</label>
                                <div className="flex items-center gap-2">
                                    {eventId && !isCreatingEvent && (
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                            Auto-grouped
                                        </span>
                                    )}
                                    {onCreateEvent && (
                                        <button
                                            type="button"
                                            onClick={() => setIsCreatingEvent(!isCreatingEvent)}
                                            className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                                        >
                                            {isCreatingEvent ? 'Cancel' : '+ New event'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {isCreatingEvent ? (
                                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                    <input
                                        type="text"
                                        placeholder="e.g. Date night, Weekend trip..."
                                        value={newEventName}
                                        onChange={e => setNewEventName(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleQuickCreateEvent();
                                            }
                                        }}
                                        className="flex-1 min-w-0 h-[36px] bg-[var(--bg-subtle)] border border-[var(--border-active)] rounded-[6px] px-3 text-[13px] text-[var(--text-primary)] outline-none"
                                        autoFocus
                                    />
                                    <div className="w-[126px] shrink-0">
                                        <GlassSelect
                                            value={newEventCategory}
                                            onChange={setNewEventCategory}
                                            searchable={false}
                                            options={EVENT_CATEGORIES.map(cat => ({ value: cat, label: cat }))}
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleQuickCreateEvent}
                                        disabled={!newEventName.trim()}
                                        className="btn btn--primary h-[36px] px-3 text-[12px] shrink-0"
                                    >
                                        Add
                                    </button>
                                </div>
                            ) : (
                                <GlassSelect
                                    value={eventId}
                                    onChange={setEventId}
                                    searchable={false}
                                    options={[
                                        {
                                            value: '',
                                            label: 'None (normal expense)',
                                            icon: <Flag size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                                        },
                                        ...(data.events || []).map(ev => ({
                                            value: ev.id,
                                            label: `${ev.name}${ev.isActive ? ' (Active)' : ''}`,
                                            icon: <Flag size={14} strokeWidth={1.5} className={ev.isActive ? 'text-[var(--status-success-fg)]' : 'text-[var(--text-muted)]'} />
                                        }))
                                    ]}
                                    placeholder="None (normal expense)"
                                />
                            )}
                        </div>
                    )}

                    {/* Lightweight Habit #Tags (Expenses & Income) */}
                    {type !== TransactionType.TRANSFER && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                                    <TagIcon size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                                    <span>Habit tags</span>
                                </label>
                                <span className="text-[11px] text-[var(--text-muted)]">Optional</span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 min-h-[38px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[8px] px-2.5 py-1.5">
                                {tags.map(tg => (
                                    <span
                                        key={tg}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[var(--bg-surface)] border border-[var(--border-active)] text-[11.5px] font-mono text-[var(--text-primary)]"
                                    >
                                        <span>#{tg}</span>
                                        <button
                                            type="button"
                                            onClick={() => removeTagValue(tg)}
                                            className="text-[var(--text-muted)] hover:text-[var(--status-error-fg)] cursor-pointer"
                                            aria-label={`Remove tag ${tg}`}
                                        >
                                            <X size={11} strokeWidth={1.5} />
                                        </button>
                                    </span>
                                ))}
                                <input
                                    type="text"
                                    value={tagInput}
                                    onChange={e => setTagInput(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' || e.key === ',') {
                                            e.preventDefault();
                                            addTagValue(tagInput);
                                        } else if (e.key === 'Backspace' && !tagInput && tags.length > 0) {
                                            removeTagValue(tags[tags.length - 1]);
                                        }
                                    }}
                                    onBlur={() => {
                                        if (tagInput.trim()) addTagValue(tagInput);
                                    }}
                                    placeholder={tags.length === 0 ? 'Add tag (e.g. date, commute)...' : 'Add tag...'}
                                    className="flex-1 min-w-[110px] bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                                />
                            </div>

                            {suggestedTags.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    {suggestedTags.map(tg => (
                                        <button
                                            key={tg}
                                            type="button"
                                            onClick={() => {
                                                Haptics.light();
                                                addTagValue(tg);
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                        >
                                            <Plus size={10} strokeWidth={1.5} />
                                            <span>#{tg}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Refund / Cashback & Outlier Flags (Expense only) */}
                    {type === TransactionType.EXPENSE && (
                        <div className="space-y-2.5 pt-1">
                            <div className="flex items-center justify-between">
                                <div>
                                    <span className="text-sm font-medium text-[var(--text-primary)] block">Refund / Cashback</span>
                                    <span className="text-[11px] text-[var(--text-muted)]">Credits wallet &amp; reduces category spend</span>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isRefund}
                                    onClick={() => { Haptics.light(); setIsRefund(!isRefund); }}
                                    className={`toggle-switch ${isRefund ? 'is-active' : ''}`}
                                >
                                    <div className="toggle-switch-thumb" />
                                </button>
                            </div>
                            <div className="flex items-center justify-between">
                                <div>
                                    <span className="text-sm font-medium text-[var(--text-primary)] block">Mark as outlier</span>
                                    <span className="text-[11px] text-[var(--text-muted)]">Exclude one-off purchase from daily burn &amp; runway</span>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isOutlier}
                                    onClick={() => { Haptics.light(); setIsOutlier(!isOutlier); }}
                                    className={`toggle-switch ${isOutlier ? 'is-active' : ''}`}
                                >
                                    <div className="toggle-switch-thumb" />
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Stealth Ghost Mode Toggle */}
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <EyeOff size={15} strokeWidth={1.5} className={isPrivate ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'} />
                            <span className="text-sm font-medium text-[var(--text-primary)]">Vault stealth (ghost mode)</span>
                        </div>
                        <button 
                            type="button"
                            role="switch"
                            aria-checked={isPrivate}
                            onClick={() => { Haptics.light(); setIsPrivate(!isPrivate); }}
                            className={`toggle-switch ${isPrivate ? 'is-active' : ''}`}
                        >
                            <div className="toggle-switch-thumb" />
                        </button>
                    </div>

                    {/* Template Preset Option */}
                    {!isEditing && type !== TransactionType.TRANSFER && (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Save size={15} strokeWidth={1.5} className={isTemplate ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'} />
                                    <span className="text-sm font-medium text-[var(--text-primary)]">Save as preset template</span>
                                </div>
                                <button 
                                    type="button"
                                    role="switch"
                                    aria-checked={isTemplate}
                                    onClick={() => { Haptics.light(); setIsTemplate(!isTemplate); }}
                                    className={`toggle-switch ${isTemplate ? 'is-active' : ''}`}
                                >
                                    <div className="toggle-switch-thumb" />
                                </button>
                            </div>

                            {isTemplate && (
                                <input 
                                    type="text" 
                                    placeholder="Preset label (e.g. Daily Coffee)..." 
                                    value={templateName} 
                                    onChange={e => setTemplateName(e.target.value)}
                                    className="w-full h-[36px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[6px] px-3 text-sm text-[var(--text-primary)] outline-none"
                                />
                            )}
                        </div>
                    )}
                </div>

                {/* Sticky Modal Footer Buttons */}
                <div className="flex-none flex justify-end gap-2.5 px-5 sm:px-6 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-5 border-t border-[var(--border-default)] bg-[var(--bg-surface)]">
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn btn--outline flex-1 sm:flex-none !h-[44px] sm:!h-[34px] px-4 text-[13.5px] sm:text-[12.5px]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={isSplitSource ? walletSplits.reduce((s, w) => s + (parseFloat(w.amount) || 0), 0) <= 0 : !amount}
                        className="btn btn--primary flex-1 sm:flex-none !h-[44px] sm:!h-[34px] px-4 text-[13.5px] sm:text-[12.5px]"
                    >
                        {isEditing ? 'Save changes' : isRefund ? 'Log refund' : 'Execute transaction'}
                    </button>
                </div>
        </BottomSheet>
    );
};
