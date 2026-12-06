import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  CaretRight,
  ClockCounterClockwise,
  Lightning,
  Microphone,
  Paperclip,
  Plus,
  X
} from '@phosphor-icons/react';
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip } from 'recharts';
import { AppData, Transaction, TransactionType, Wallet } from '../../types';
import { PredictiveEngine } from '../../services/PredictiveEngine';
import { LedgerEngine } from '../../services/LedgerEngine';
import { sendRabbAiImageMessage, sendRabbAiTextMessage, RabbAiMessage } from '../../services/rabbAiService';
import { getDashboardGreeting } from '../../utils/greetings';
import { resolveTransactionTimestamp } from '../../utils/formatters';
import { parseQuickLogInput } from '../../utils/quickLogParser';
import { ExchangeRateService } from '../../services/ExchangeRateService';
import { Haptics } from '../../services/haptics';
import { LayerCard } from '../shared/LayerCard';
import { HorizontalScrollArea } from '../shared/HorizontalScrollArea';
import { NoDataWave } from '../shared/NoDataWave';
import { CoinFlipLoader } from '../shared/CoinFlipLoader';
import { CloudflareDateRangePicker, DateRange } from '../shared/CloudflareDateRangePicker';
import { BalanceHero } from '../dashboard/BalanceHero';
import { DailyBudget } from '../dashboard/DailyBudget';
import { FinancialHealthScore } from '../dashboard/WorkstationWidgets';
import { StreakDisplay } from '../dashboard/StreakDisplay';
import { LocalAdvisor } from '../dashboard/LocalAdvisor';
import { BudgetAlerts } from '../dashboard/BudgetAlerts';
import { SimulationModule } from '../dashboard/SimulationModule';
import { GuardrailsStrip } from '../dashboard/GuardrailsStrip';
import { ActiveEventBanner } from '../events/ActiveEventBanner';

interface MobileDashboardProps {
  data: AppData;
  setView: (view: any) => void;
  updateData: (data: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
  onAddTransactionRequest: (type: TransactionType, quickData?: any) => void;
  onEditTransaction: (t: Transaction) => void;
  onDeleteTemplate?: (id: string) => void;
  onAddTransaction?: (t: any) => void;
  onOpenRabbAi?: (query: { text: string; image?: string }) => void;
  onOpenEvents?: (eventId?: string) => void;
}

export const MobileDashboard: React.FC<MobileDashboardProps> = ({
  data,
  setView,
  updateData,
  formatMoney,
  onAddTransactionRequest,
  onEditTransaction,
  onAddTransaction,
  onOpenRabbAi,
  onOpenEvents
}) => {
  const [commandText, setCommandText] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<string | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<{
    text: string;
    promptText?: string;
    loggedItems?: Array<{
      amount: number;
      category: string;
      description: string;
      type: TransactionType;
    }>;
    isLogged?: boolean;
    loggedIds?: string[];
  } | null>(null);
  const [isSimOpen, setIsSimOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    return { startDate: start, endDate: end, label: 'Last 30 days' };
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  const currentWallet = data.wallets.find((w: Wallet) => w.id === data.currentWalletId);
  const currency = ExchangeRateService.normalizeSymbol(currentWallet?.currency || data.settings.currencySymbol);
  const userName = data.profile?.name ? data.profile.name.split(' ')[0] : 'alif';
  const greeting = useMemo(() => getDashboardGreeting(userName), [userName]);

  // Strict active-wallet isolation
  const walletTransactions = useMemo(
    () =>
      data.transactions.filter((t: Transaction) => {
        if (t.walletId !== data.currentWalletId) return false;
        if (data.settings.privacyMode && t.isPrivate) return false;
        return true;
      }),
    [data.transactions, data.currentWalletId, data.settings.privacyMode]
  );

  const walletTotals = LedgerEngine.getWalletTotals(walletTransactions, data.currentWalletId);
  const totalIncome = walletTotals.income;
  const totalExpense = walletTotals.expense;
  const balance = walletTotals.balance;

  const adjustedBalance = PredictiveEngine.getAdjustedBalance(data, balance);
  const runwayDays = PredictiveEngine.getRunwayDays(data, balance);
  const futureLiability = PredictiveEngine.getFutureLiabilities(data, 30);
  const goalProgress =
    currentWallet?.type === 'GOAL' ? Math.min((balance / (currentWallet.targetAmount || 1)) * 100, 100) : 0;

  const today = new Date().toISOString().split('T')[0];
  const dailySpent = PredictiveEngine.getDailyBaselineSpent(data, today);
  const dailyLimit = data.profile.dailyGoal || 0;
  const dailyProgress = dailyLimit > 0 ? Math.min((dailySpent / dailyLimit) * 100, 100) : 0;
  const isOverBudget = dailyLimit > 0 && dailySpent > dailyLimit;

  const recentTransactions = useMemo(() => walletTransactions.slice(0, 5), [walletTransactions]);

  const { chartData, timeframeExpense, deltaPercent, isDeltaLower } = useMemo(() => {
    const end = dateRange.endDate || new Date();
    const start = dateRange.startDate || new Date(Date.now() - 30 * 86400000);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const daysCount = Math.max(1, Math.min(Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1, 90));

    const currentPeriodSpend: number[] = [];
    const prevPeriodSpend: number[] = [];

    const points = [...Array(daysCount)].map((_, i) => {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      const label =
        daysCount <= 7
          ? d.toLocaleDateString('en-US', { weekday: 'short' })
          : d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' });
      const spent = walletTransactions
        .filter(t => t.type === TransactionType.EXPENSE && t.date.startsWith(dateStr))
        .reduce((s, t) => s + t.amount, 0);
      currentPeriodSpend.push(spent);
      return { name: label, spent };
    });

    for (let i = 0; i < daysCount; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() - (daysCount - i));
      const dateStr = d.toISOString().split('T')[0];
      const spent = walletTransactions
        .filter(t => t.type === TransactionType.EXPENSE && t.date.startsWith(dateStr))
        .reduce((s, t) => s + t.amount, 0);
      prevPeriodSpend.push(spent);
    }

    const currentTotal = currentPeriodSpend.reduce((a, b) => a + b, 0);
    const prevTotal = prevPeriodSpend.reduce((a, b) => a + b, 0);
    const delta = prevTotal > 0 ? Math.round(((currentTotal - prevTotal) / prevTotal) * 100) : 0;

    return {
      chartData: points,
      timeframeExpense: currentTotal,
      deltaPercent: Math.abs(delta),
      isDeltaLower: delta < 0
    };
  }, [walletTransactions, dateRange]);

  const categoryTotals = useMemo(() => {
    return (data.categories || [])
      .filter(c => c.type === TransactionType.EXPENSE && c.name !== 'Transfer')
      .map(cat => {
        const amount = walletTransactions
          .filter(t => t.type === TransactionType.EXPENSE && t.category === cat.name)
          .reduce((sum, t) => sum + t.amount, 0);
        return { ...cat, amount, percent: totalExpense > 0 ? (amount / totalExpense) * 100 : 0 };
      })
      .filter(c => c.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  }, [data.categories, walletTransactions, totalExpense]);

  const budgetAlerts = useMemo(() => {
    const spentMonthByCategory: Record<string, number> = {};
    const currentMonthStr = today.slice(0, 7);
    walletTransactions
      .filter(t => t.type === TransactionType.EXPENSE && t.date.startsWith(currentMonthStr))
      .forEach(t => {
        spentMonthByCategory[t.category] = (spentMonthByCategory[t.category] || 0) + t.amount;
      });

    return Object.entries(data.settings.budgetLimits || {})
      .map(([cat, config]: [string, any]) => {
        const limit = typeof config === 'number' ? config : config?.limit || 0;
        const spent = spentMonthByCategory[cat] || 0;
        const percent = limit > 0 ? (spent / limit) * 100 : 0;
        return { category: cat, limit, spent, percent };
      })
      .filter(b => b.percent >= 80 && b.limit > 0)
      .sort((a, b) => b.percent - a.percent);
  }, [walletTransactions, data.settings.budgetLimits, today]);

  const handleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    Haptics.light();
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results).map((r: any) => r[0].transcript).join('');
      setCommandText(transcript);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => setSelectedReceipt(reader.result as string);
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleQuickSubmit = async () => {
    const text = commandText.trim();
    const receipt = selectedReceipt;
    if (!text && !receipt) return;
    Haptics.light();
    setCommandText('');
    setSelectedReceipt(null);

    const logLocalQuickItems = (parsed: ReturnType<typeof parseQuickLogInput>) => {
      if (!parsed || parsed.items.length === 0) return false;
      const walletId = data.currentWalletId || data.wallets?.[0]?.id || 'default';
      const loggedIds: string[] = [];
      const newTransactions: Transaction[] = [];
      for (const item of parsed.items) {
        const txId = crypto.randomUUID();
        loggedIds.push(txId);
        const newTx: Transaction = {
          id: txId,
          amount: item.amount,
          type: item.type,
          category: item.category,
          date: resolveTransactionTimestamp(),
          note: item.description,
          walletId: item.walletId || walletId,
          ...(item.eventId ? { eventId: item.eventId } : {}),
          ...(item.tags && item.tags.length > 0 ? { tags: item.tags } : {})
        };
        newTransactions.push(newTx);
        if (onAddTransaction) {
          onAddTransaction(newTx);
        }
      }
      if (!onAddTransaction && newTransactions.length > 0) {
        updateData({ transactions: [...newTransactions.reverse(), ...data.transactions] });
      }
      const eventSuffix = parsed.matchedEventName ? ` in ${parsed.matchedEventName}` : '';
      const summaryText =
        parsed.items.length === 1
          ? `Logged ${parsed.items[0].description} (${formatMoney(parsed.items[0].amount, currency)}) under ${parsed.items[0].category}${eventSuffix}.`
          : `Logged ${parsed.items.length} items totaling ${formatMoney(parsed.totalAmount, currency)}${eventSuffix}.`;
      setAiFeedback({
        text: summaryText,
        promptText: text,
        loggedItems: parsed.items,
        isLogged: true,
        loggedIds
      });
      return true;
    };

    if (!data.settings?.enableAiParsing) {
      if (!receipt && text && logLocalQuickItems(parseQuickLogInput(text, data))) {
        return;
      }
      onAddTransactionRequest(TransactionType.EXPENSE, text ? { note: text } : undefined);
      return;
    }

    // AI enabled: smartly log & respond inline with RabbAi (never hijacks user to chatbot)
    setIsAiLoading(true);
    setAiFeedback(null);
    try {
      const aiMsg: RabbAiMessage = receipt
        ? await sendRabbAiImageMessage(receipt, text, data)
        : await sendRabbAiTextMessage(text, [], data);

      const rawExtracted =
        aiMsg.extractedTransactions && aiMsg.extractedTransactions.length > 0
          ? aiMsg.extractedTransactions
          : aiMsg.extractedTransaction
            ? [aiMsg.extractedTransaction]
            : [];

      const toLog = rawExtracted.filter(item => item && item.amount > 0 && item.isLogged !== false);
      const extractedTags = Array.from(text.matchAll(/#([a-zA-Z0-9_-]+)/g))
        .map(m => m[1].trim().toLowerCase())
        .filter((v, i, arr) => v && arr.indexOf(v) === i);
      const activeEvent = (data.events || []).find(ev => ev.isActive);
      const walletId = data.currentWalletId || data.wallets?.[0]?.id || 'default';

      const loggedIds: string[] = [];
      const newTransactions: Transaction[] = [];

      for (const ext of toLog) {
        const txId = crypto.randomUUID();
        loggedIds.push(txId);
        const newTx: Transaction = {
          id: txId,
          amount: ext.amount,
          type: ext.type,
          category: ext.category,
          date: resolveTransactionTimestamp(ext.date || undefined),
          note: ext.description,
          walletId,
          ...(ext.type === TransactionType.EXPENSE && (ext.eventId || activeEvent?.id)
            ? { eventId: ext.eventId || activeEvent?.id }
            : {}),
          ...((ext.tags && ext.tags.length > 0) || extractedTags.length > 0
            ? { tags: Array.from(new Set([...(ext.tags || []), ...extractedTags])) }
            : {})
        };
        newTransactions.push(newTx);
        if (onAddTransaction) onAddTransaction(newTx);
      }

      if (!onAddTransaction && newTransactions.length > 0) {
        updateData({ transactions: [...newTransactions.reverse(), ...data.transactions] });
      }

      setAiFeedback({
        text: aiMsg.text,
        promptText: text,
        loggedItems: toLog.length > 0 ? toLog : undefined,
        isLogged: toLog.length > 0,
        loggedIds: loggedIds.length > 0 ? loggedIds : undefined
      });
    } catch {
      if (!receipt && text && logLocalQuickItems(parseQuickLogInput(text, data))) {
        return;
      }
      setAiFeedback({
        text: 'Could not reach RabbAi. Please try again or log manually.',
        promptText: text
      });
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleUndoLog = () => {
    Haptics.light();
    const idsToRemove = new Set<string>(aiFeedback?.loggedIds || []);
    if (idsToRemove.size > 0) {
      updateData({
        transactions: data.transactions.filter(t => !idsToRemove.has(t.id))
      });
      setAiFeedback(prev => (prev ? { ...prev, isLogged: false } : null));
    }
  };

  const formatTxTime = (iso: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-3 pb-3 animate-in fade-in duration-300">
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        onChange={handleReceiptUpload}
        className="hidden"
      />

      {/* 1. Calm Greeting + Compact Single-Line Quick Bar */}
      <div className="space-y-2.5 pt-0.5">
        <h1 className="text-[18px] sm:text-[22px] leading-[1.2] tracking-[-0.015em] font-medium text-[var(--text-primary)] text-center px-0.5">
          {greeting}
        </h1>

        {selectedReceipt && (
          <div className="relative inline-block">
            <img
              src={selectedReceipt}
              alt="Receipt preview"
              className="w-11 h-11 object-cover rounded-[6px] border border-[var(--border-default)]"
            />
            <button
              type="button"
              onClick={() => setSelectedReceipt(null)}
              aria-label="Remove receipt"
              className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-black/90 rounded-full text-white flex items-center justify-center active:scale-90 transition-transform duration-100 ease-out cursor-pointer"
            >
              <X size={10} />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 h-[38px] pl-3 pr-1 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-default)] focus-within:border-[var(--border-active)] transition-colors">
          <input
            type="text"
            enterKeyHint="send"
            value={commandText}
            onChange={e => setCommandText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleQuickSubmit();
              }
            }}
            placeholder={
              data.settings?.enableAiParsing
                ? 'Log "500tk lunch" or "+18k tuition"...'
                : 'Type a quick note to log...'
            }
            className="input-reset flex-1 min-w-0 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer shrink-0"
            title="Attach receipt"
            aria-label="Attach receipt"
          >
            <Paperclip size={15} strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={handleVoiceInput}
            className={`w-7 h-7 rounded-[6px] flex items-center justify-center active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer shrink-0 ${
              isListening ? 'text-[var(--status-error-fg)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="Voice input"
            aria-label="Voice input"
          >
            <Microphone size={15} strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={handleQuickSubmit}
            disabled={isAiLoading || (!commandText.trim() && !selectedReceipt)}
            style={{ padding: 0 }}
            className="btn btn--primary btn--icon !w-[28px] !h-[28px] rounded-[6px] flex items-center justify-center shrink-0 disabled:opacity-35"
            title="Send"
            aria-label="Send"
          >
            {isAiLoading ? <CoinFlipLoader size={13} /> : <ArrowUp size={13} weight="bold" className="shrink-0" />}
          </button>
        </div>

        {/* Inline RabbAi Smart Log Feedback (stays on Dashboard, never hijacks to chatbot) */}
        {isAiLoading && (
          <div className="p-2.5 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center gap-2.5 text-[12px] text-[var(--text-secondary)] animate-in fade-in">
            <CoinFlipLoader size={16} />
            <span>RabbAi is logging...</span>
          </div>
        )}

        {aiFeedback && !isAiLoading && (
          <div className="p-3 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-default)] space-y-2 animate-in fade-in">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[12.5px] text-[var(--text-primary)] leading-relaxed">
                {aiFeedback.text}
              </p>
              <button
                type="button"
                onClick={() => setAiFeedback(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer shrink-0"
              >
                <X size={12} />
              </button>
            </div>
            {aiFeedback.loggedItems && aiFeedback.loggedItems.length > 0 ? (
              <div className="pt-2 border-t border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {aiFeedback.loggedItems.map((item, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[var(--bg-subtle)] border border-[var(--border-default)]"
                    >
                      <span className={`font-mono font-semibold ${
                        item.type === TransactionType.INCOME ? 'text-[var(--status-success-fg)]' : 'text-[var(--text-primary)]'
                      }`}>
                        {item.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(item.amount, currency)}
                      </span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--accent)] font-medium">{item.category}</span>
                    </span>
                  ))}
                </div>
                {aiFeedback.isLogged && (
                  <div className="flex items-center gap-2 ml-auto">
                    <span className="text-emerald-400 font-medium text-[11px]">✓ Recorded</span>
                    <button
                      type="button"
                      onClick={handleUndoLog}
                      className="text-[11px] text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                    >
                      Undo
                    </button>
                  </div>
                )}
              </div>
            ) : onOpenRabbAi && aiFeedback.promptText ? (
              <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => onOpenRabbAi({ text: aiFeedback.promptText! })}
                  className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                >
                  <span>Continue in RabbAi</span>
                  <CaretRight size={11} strokeWidth={1.5} />
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Phase 1: Active Event / Day Mode Context Strip */}
      <ActiveEventBanner
        data={data}
        updateData={updateData}
        formatMoney={formatMoney}
        currencySymbol={currency}
        onOpenEvents={onOpenEvents || (() => setView('events'))}
      />

      {/* 2. Hero Balance Card */}
      <BalanceHero
        balance={balance}
        adjustedBalance={adjustedBalance}
        totalIncome={totalIncome}
        totalExpense={totalExpense}
        goalProgress={goalProgress}
        currentWallet={currentWallet}
        data={data}
        updateData={updateData}
        formatMoney={formatMoney}
        onAddTransactionRequest={onAddTransactionRequest}
        refreshing={isRefreshing}
      />

      {/* 2b. Daily Guardrails Strip (Safe-to-Spend, Dual Runway, Quick Simulator & Tuition +1) */}
      <GuardrailsStrip
        data={data}
        updateData={updateData}
        formatMoney={formatMoney}
        onOpenSimulator={() => setIsSimOpen(true)}
        onNavigate={setView}
      />

      {/* 3. Quick Action Pills */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onPointerDown={() => Haptics.light()}
          onClick={() => {
            onAddTransactionRequest(TransactionType.EXPENSE);
          }}
          className="h-[34px] px-2 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer active:scale-[0.97] active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out"
        >
          <Plus size={13} className="text-[var(--status-error-fg)] shrink-0" />
          <span>Expense</span>
        </button>

        <button
          type="button"
          onPointerDown={() => Haptics.light()}
          onClick={() => {
            onAddTransactionRequest(TransactionType.INCOME);
          }}
          className="h-[34px] px-2 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer active:scale-[0.97] active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out"
        >
          <ArrowUpRight size={13} className="text-[var(--status-success-fg)] shrink-0" />
          <span>Income</span>
        </button>

        <button
          type="button"
          onPointerDown={() => Haptics.light()}
          onClick={() => {
            setIsSimOpen(true);
          }}
          className="h-[34px] px-2 rounded-[7px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer active:scale-[0.97] active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out"
        >
          <Lightning size={13} className="text-[var(--status-warning-fg)] shrink-0" />
          <span>Simulate</span>
        </button>
      </div>

      {/* 4. Horizontal Snap Carousel for Key Metrics */}
      <HorizontalScrollArea
        wrapperClassName="-mx-3.5"
        className="px-3.5 scroll-pl-3.5 flex gap-2 snap-x snap-mandatory"
        fadeWidth={28}
      >
        <div className="w-[66%] shrink-0 snap-start">
          <DailyBudget
            dailySpent={dailySpent}
            dailyLimit={dailyLimit}
            dailyProgress={dailyProgress}
            isOverBudget={isOverBudget}
            data={data}
            updateData={updateData}
            formatMoney={formatMoney}
          />
        </div>

        <div className="w-[66%] shrink-0 snap-start">
          <FinancialHealthScore data={data} />
        </div>

        <div className="w-[66%] shrink-0 snap-start">
          <LayerCard className="px-3 py-2.5 flex flex-col justify-between h-full">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  30-day outlook
                </span>
                <span className="text-[10.5px] font-mono text-[var(--text-secondary)]">
                  {balance <= 0 ? '0d runway' : !isFinite(runwayDays) || runwayDays >= 365 ? '365+d runway' : `${runwayDays}d runway`}
                </span>
              </div>
              <div className="text-[18px] font-semibold text-[var(--text-primary)] font-mono leading-tight">
                {formatMoney(futureLiability, currency)}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Scheduled liabilities
              </div>
            </div>
            <div className="pt-2.5">
              <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[var(--status-warning-fg)] rounded-full"
                  style={{
                    width: `${Math.min(100, balance > 0 ? (futureLiability / balance) * 100 : futureLiability > 0 ? 100 : 0)}%`
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Balance impact</span>
                <span className="font-mono text-[var(--text-primary)] font-medium">
                  {balance > 0 ? Math.round((futureLiability / balance) * 100) : futureLiability > 0 ? 100 : 0}%
                </span>
              </div>
            </div>
          </LayerCard>
        </div>

        <div className="w-[66%] shrink-0 snap-start">
          <StreakDisplay data={data} />
        </div>
      </HorizontalScrollArea>

      {/* 5. Recent Activity Feed */}
      <LayerCard className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-[var(--text-primary)]">
            Recent activity
          </span>
          <button
            type="button"
            onClick={() => setView('history')}
            className="text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-0.5 cursor-pointer"
          >
            <span>View all</span>
            <CaretRight size={11} />
          </button>
        </div>

        {recentTransactions.length > 0 ? (
          <div className="divide-y divide-[var(--border-default)]">
            {recentTransactions.map(tx => (
              <button
                key={tx.id}
                type="button"
                onClick={() => onEditTransaction(tx)}
                className="w-full py-2 flex items-center justify-between gap-2.5 text-left cursor-pointer active:opacity-75"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-[var(--text-primary)] truncate">
                    {tx.note || tx.category}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                    <span className="truncate">{tx.category}</span>
                    {tx.date && (
                      <>
                        <span>·</span>
                        <span className="font-mono shrink-0">{formatTxTime(tx.date)}</span>
                      </>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[13px] font-mono tabular-nums font-medium shrink-0 ${
                    tx.type === TransactionType.INCOME
                      ? 'text-[var(--status-success-fg)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  {tx.type === TransactionType.INCOME ? '+' : '-'}
                  {formatMoney(tx.amount, currency)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="py-4 text-center text-[12px] text-[var(--text-muted)] flex flex-col items-center gap-1.5">
            <ClockCounterClockwise size={16} strokeWidth={1.5} />
            <span>No transactions in this wallet yet.</span>
          </div>
        )}
      </LayerCard>

      {budgetAlerts.length > 0 && (
        <BudgetAlerts budgetAlerts={budgetAlerts} data={data} formatMoney={formatMoney} />
      )}

      <SimulationModule isOpen={isSimOpen} onClose={() => setIsSimOpen(false)} data={data} />
    </div>
  );
};
