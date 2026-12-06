import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CaretRight,
  Plus,
  Microphone,
  ArrowUp,
  ArrowRight,
  Paperclip,
  X,
  Sparkle,
  Lightning,
  ClockCounterClockwise,
  DotsThree,
  SlidersHorizontal,
  ChartLineUp,
  MagnifyingGlass as Search,
  Wallet as WalletIcon,
  Check,
  SquaresFour as LayoutGrid,
  Pulse as Activity,
  TrendUp as TrendingUp,
  HandCoins,
  Sliders,
  Calendar,
  UserCircle,
  Prohibit as Ban,
  Database,
  ShieldCheck,
  FileText
} from '@phosphor-icons/react';
import Papa from 'papaparse';
import { saveAs } from 'file-saver';
import { AuditLogger } from '../../services/auditLog';
import { getDashboardGreeting } from '../../utils/greetings';
import { resolveTransactionTimestamp } from '../../utils/formatters';
import { parseQuickLogInput, ParsedQuickTransaction } from '../../utils/quickLogParser';
import { SpotifyIcon } from '../shared/SpotifyIcon';
import { parseTransactionWithAI, AIParsedTransaction } from '../../services/aiService';
import { Transaction, TransactionType, AppData, Wallet, Category } from '../../types';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { PredictiveEngine } from '../../services/PredictiveEngine';
import { LedgerEngine } from '../../services/LedgerEngine';
import { BalanceHero } from '../dashboard/BalanceHero';
import { DailyBudget } from '../dashboard/DailyBudget';
import { FinancialHealthScore } from '../dashboard/WorkstationWidgets';
import { StreakDisplay } from '../dashboard/StreakDisplay';
import { LocalAdvisor } from '../dashboard/LocalAdvisor';
import { BudgetAlerts } from '../dashboard/BudgetAlerts';
import { SimulationModule } from '../dashboard/SimulationModule';
import { GuardrailsStrip } from '../dashboard/GuardrailsStrip';
import { CloudflareDateRangePicker, DateRange } from '../shared/CloudflareDateRangePicker';
import { AiStarIcon } from '../shared/AiStarIcon';
import { CoinFlipLoader } from '../shared/CoinFlipLoader';
import { NoDataWave } from '../shared/NoDataWave';
import { sendRabbAiTextMessage, sendRabbAiImageMessage, RabbAiMessage } from '../../services/rabbAiService';
import { Haptics } from '../../services/haptics';
import { LayerCard } from '../shared/LayerCard';
import { ActiveEventBanner } from '../events/ActiveEventBanner';

interface DesktopDashboardProps {
  data: AppData;
  setView: (view: any) => void;
  updateData: (data: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
  onAddTransactionRequest: (type: TransactionType, quickData?: any) => void;
  onEditTransaction: (t: Transaction) => void;
  onDeleteTemplate: (id: string) => void;
  onAddTransaction?: (t: any) => void;
  onOpenRabbAi?: (query: { text: string; image?: string }) => void;
  onOpenEvents?: (eventId?: string) => void;
}

type Timeframe = '7d' | '30d' | 'month';

export const DesktopDashboard: React.FC<DesktopDashboardProps> = ({ 
  data, 
  setView, 
  updateData, 
  formatMoney, 
  onAddTransactionRequest, 
  onEditTransaction, 
  onDeleteTemplate,
  onAddTransaction,
  onOpenRabbAi,
  onOpenEvents
}) => {
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 30);
    return {
      startDate: start,
      endDate: end,
      label: 'Last 30 days',
      presetKey: '30d'
    };
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSimOpen, setIsSimOpen] = useState(false);

  // RabbAi Hero Command State
  const [commandText, setCommandText] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<string | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<{
    text: string;
    promptText?: string;
    extractedTx?: any;
    loggedItems?: Array<{
      amount: number;
      category: string;
      description: string;
      type: TransactionType;
    }>;
    isLogged?: boolean;
    loggedId?: string;
    loggedIds?: string[];
  } | null>(null);

  const [activeMenu, setActiveMenu] = useState<'status' | 'actions' | 'recents' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Smart Search Box State
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportInputRef = useRef<HTMLInputElement>(null);

  const [isMobileScreen, setIsMobileScreen] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);

  useEffect(() => {
    const check = () => setIsMobileScreen(window.innerWidth < 640);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);


  // Close search suggestions when clicking outside
  useEffect(() => {
    const handleSearchClickOutside = (e: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleSearchClickOutside);
    document.addEventListener('touchstart', handleSearchClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleSearchClickOutside);
      document.removeEventListener('touchstart', handleSearchClickOutside);
    };
  }, []);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchFocused(true);
      }
      if (e.key === 'Escape') {
        setIsSearchFocused(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    if (activeMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [activeMenu]);

  const recognitionRef = useRef<any>(null);

  const currentWallet = data.wallets.find((w: Wallet) => w.id === data.currentWalletId);
  const currency = currentWallet?.currency || data.settings.currencySymbol;
  const userName = data.profile?.name ? data.profile.name.split(' ')[0] : 'alif';
  const heroGreeting = useMemo(() => getDashboardGreeting(userName), [userName]);

  // Filter transactions for current wallet
  const walletTransactions = useMemo(() => 
    data.transactions.filter((t: Transaction) => {
      const isWalletMatch = t.walletId === data.currentWalletId;
      if (data.settings.privacyMode && t.isPrivate) return false;
      return isWalletMatch;
    })
  , [data.transactions, data.currentWalletId, data.settings.privacyMode]);

  const walletTotals = LedgerEngine.getWalletTotals(walletTransactions, data.currentWalletId);
  const totalIncome = walletTotals.income;
  const totalExpense = walletTotals.expense;
  const balance = walletTotals.balance;

  const adjustedBalance = PredictiveEngine.getAdjustedBalance(data, balance);
  const runwayDays = PredictiveEngine.getRunwayDays(data, balance);
  const futureLiability = PredictiveEngine.getFutureLiabilities(data, 30);

  const goalWallets = data.wallets.filter((w: Wallet) => w.type === 'GOAL');
  const goalProgress = currentWallet?.type === 'GOAL' ? Math.min((balance / (currentWallet.targetAmount || 1)) * 100, 100) : 0;

  // Daily budget calculations (scoped to active wallet, excluding isolated events)
  const today = new Date().toISOString().split('T')[0];
  const dailySpent = PredictiveEngine.getDailyBaselineSpent(data, today);
  const dailyLimit = data.profile.dailyGoal || 0;
  const dailyProgress = dailyLimit > 0 ? Math.min((dailySpent / dailyLimit) * 100, 100) : 0;
  const isOverBudget = dailyLimit > 0 && dailySpent > dailyLimit;

  // DateRange chart calculation
  const { chartData, timeframeExpense, deltaPercent, isDeltaLower } = useMemo(() => {
    const end = dateRange.endDate || new Date();
    const start = dateRange.startDate || new Date(Date.now() - 30 * 86400000);
    
    // Calculate total days count in the range
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const daysCount = Math.max(1, Math.min(Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1, 90));

    const currentPeriodSpend: number[] = [];
    const prevPeriodSpend: number[] = [];

    const points = [...Array(daysCount)].map((_, i) => {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];
      const label = daysCount <= 7 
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

    let delta = 0;
    if (prevTotal > 0) {
      delta = Math.round(((currentTotal - prevTotal) / prevTotal) * 100);
    }

    return {
      chartData: points,
      timeframeExpense: currentTotal,
      deltaPercent: Math.abs(delta),
      isDeltaLower: delta <= 0
    };
  }, [walletTransactions, dateRange]);

  // 1-Tap Micro-Habit Quick-Log items (templates + top recurring expense habits)
  const oneTapHabits = useMemo(() => {
    type HabitChip = {
      id: string;
      label: string;
      category: string;
      amount: number | null;
      note: string;
      type: TransactionType;
      source: 'template' | 'habit' | 'starter';
    };

    const chips: HabitChip[] = [];
    const seenKeys = new Set<string>();

    // 1. User-saved preset templates first
    for (const tpl of (data.templates || []).slice(0, 5)) {
      const key = `${tpl.name.toLowerCase()}::${tpl.category.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      chips.push({
        id: `tpl_${tpl.id}`,
        label: tpl.name,
        category: tpl.category,
        amount: tpl.amount,
        note: tpl.note || tpl.name,
        type: tpl.type,
        source: 'template'
      });
    }

    // 2. Frequent expense habits from recent wallet history
    if (chips.length < 5) {
      const habitBuckets: Record<string, { label: string; category: string; total: number; count: number; lastIdx: number }> = {};
      walletTransactions
        .filter(t => t.type === TransactionType.EXPENSE && t.category !== Category.TRANSFER && t.amount > 0)
        .slice(0, 100)
        .forEach((t, idx) => {
          const cleanNote = (t.note || '').trim();
          const label = cleanNote && cleanNote.length <= 24 ? cleanNote : t.category;
          const key = `${label.toLowerCase()}::${t.category.toLowerCase()}`;
          if (!habitBuckets[key]) {
            habitBuckets[key] = { label, category: t.category, total: 0, count: 0, lastIdx: idx };
          }
          habitBuckets[key].total += t.amount;
          habitBuckets[key].count += 1;
        });

      const ranked = Object.entries(habitBuckets)
        .sort((a, b) => (b[1].count - a[1].count) || (a[1].lastIdx - b[1].lastIdx));

      for (const [key, b] of ranked) {
        if (chips.length >= 5) break;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const avgAmt = Math.round((b.total / b.count) * 100) / 100;
        chips.push({
          id: `hab_${key}`,
          label: b.label,
          category: b.category,
          amount: avgAmt,
          note: b.label,
          type: TransactionType.EXPENSE,
          source: 'habit'
        });
      }
    }

    // 3. Fallback starter chips when brand new (opens modal prefilled)
    if (chips.length === 0) {
      const starters: Array<{ label: string; category: string }> = [
        { label: 'Coffee / Snacks', category: Category.SNACKS },
        { label: 'Lunch', category: Category.LUNCH },
        { label: 'Ride / Transit', category: Category.TRANSPORT },
        { label: 'Dinner', category: Category.DINNER }
      ];
      for (const st of starters) {
        chips.push({
          id: `starter_${st.category}`,
          label: st.label,
          category: st.category,
          amount: null,
          note: st.label,
          type: TransactionType.EXPENSE,
          source: 'starter'
        });
      }
    }

    return chips.slice(0, 5);
  }, [data.templates, walletTransactions]);

  const handleOneTapHabit = (habit: { label: string; category: string; amount: number | null; note: string; type: TransactionType }) => {
    Haptics.light();
    if (habit.amount === null || habit.amount <= 0) {
      onAddTransactionRequest(habit.type, { category: habit.category });
      return;
    }

    const walletId = data.currentWalletId || data.wallets?.[0]?.id || 'default';
    const txId = crypto.randomUUID();
    const activeEv = (data.events || []).find(e => e.isActive);
    const newTx: Transaction = {
      id: txId,
      amount: habit.amount,
      type: habit.type,
      category: habit.category,
      date: resolveTransactionTimestamp(),
      note: habit.note,
      walletId,
      ...(habit.type === TransactionType.EXPENSE && activeEv ? { eventId: activeEv.id } : {})
    };

    if (onAddTransaction) {
      onAddTransaction(newTx);
    } else {
      updateData({ transactions: [newTx, ...data.transactions] });
    }

    const eventSuffix = habit.type === TransactionType.EXPENSE && activeEv ? ` in ${activeEv.name}` : '';
    setAiFeedback({
      text: `1-tap logged ${habit.label} (${formatMoney(habit.amount, currency)}) under ${habit.category}${eventSuffix}.`,
      extractedTx: { amount: habit.amount, category: habit.category, description: habit.note, type: habit.type },
      loggedItems: [{ amount: habit.amount, category: habit.category, description: habit.note, type: habit.type }],
      isLogged: true,
      loggedId: txId,
      loggedIds: [txId]
    });
  };

  // Quick Action suggestions
  const quickActions = useMemo(() => {
    const counts: Record<string, number> = {};
    walletTransactions.slice(0, 150).forEach(t => {
      if (t.type === TransactionType.EXPENSE) {
        counts[t.category] = (counts[t.category] || 0) + 1;
      }
    });
    const sortedCategories = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([cat]) => cat);
    const hour = new Date().getHours();
    let timeSuggestion = Category.SNACKS;
    if (hour >= 5 && hour < 11) timeSuggestion = Category.BREAKFAST;
    else if (hour >= 11 && hour < 16) timeSuggestion = Category.LUNCH;
    else if (hour >= 16 && hour < 21) timeSuggestion = Category.DINNER;
    
    const actions: string[] = [];
    for (const cat of sortedCategories) { if (actions.length < 2 && cat !== timeSuggestion) actions.push(cat); }
    actions.push(timeSuggestion);
    for (const cat of sortedCategories) { if (actions.length < 4 && !actions.includes(cat)) actions.push(cat); }
    const defaults = [Category.TRANSPORT, Category.SHOPPING, Category.BILLS, Category.FOOD_DELIVERY];
    for (const def of defaults) { if (actions.length < 4 && !actions.includes(def)) actions.push(def); }
    return actions.slice(0, 4);
  }, [walletTransactions]);

  // Category distribution calculation
  const categoryTotals = useMemo(() => {
    return data.categories.map(cat => {
      const amount = walletTransactions
        .filter(t => t.category === cat.name && t.type === TransactionType.EXPENSE)
        .reduce((s, t) => s + t.amount, 0);
      const percent = totalExpense > 0 ? (amount / totalExpense) * 100 : 0;
      return { ...cat, amount, percent };
    }).filter(c => c.amount > 0).sort((a, b) => b.amount - a.amount);
  }, [data.categories, walletTransactions, totalExpense]);

  // Budget alerts
  const todayStr = new Date().toISOString().split('T')[0];
  const monthStr = new Date().toISOString().slice(0, 7);
  const spentTodayByCategory = walletTransactions
    .filter(t => t.type === TransactionType.EXPENSE && t.date.startsWith(todayStr))
    .reduce((acc: any, t) => { acc[t.category] = (acc[t.category] || 0) + t.amount; return acc; }, {});

  const spentMonthByCategory = walletTransactions
    .filter(t => t.type === TransactionType.EXPENSE && t.date.startsWith(monthStr))
    .reduce((acc: any, t) => { acc[t.category] = (acc[t.category] || 0) + t.amount; return acc; }, {});
  
  const budgetAlerts = Object.entries(data.settings.budgetLimits || {})
    .map(([cat, config]: any) => {
      const normalized = typeof config === 'number' ? { limit: config, period: 'MONTHLY' } : config;
      const spent = normalized.period === 'DAILY' ? (spentTodayByCategory[cat] || 0) : (spentMonthByCategory[cat] || 0);
      return { cat, limit: normalized.limit, period: normalized.period, spent };
    })
    .filter((b: any) => b.limit > 0 && b.spent > b.limit * 0.7)
    .sort((a: any, b: any) => (b.spent/b.limit) - (a.spent/a.limit));

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const maxChartValue = Math.max(...chartData.map(d => d.spent || 0), 10);

  // Handle Command Bar Text Change
  const handleCommandChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const val = e.target.value;
    if (val.length > 4000) return;
    setCommandText(val);
  };

  // Image Upload for Receipt
  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Haptics.light();
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedReceipt(reader.result as string);
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // JSON Backup File Restore / Import
  const handleJsonImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Haptics.light();
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        if (imported && typeof imported === 'object') {
          updateData(imported);
          alert("Backup successfully restored.");
        }
      } catch {
        alert("Failed to parse JSON backup file.");
      }
    };
    reader.readAsText(file);
    if (jsonImportInputRef.current) jsonImportInputRef.current.value = '';
  };

  // Direct CSV Export
  const exportTransactionsCSV = () => {
    Haptics.light();
    const txs = (data.transactions || []).map(t => ({
      Date: t.date,
      Type: t.type,
      Category: t.category,
      Amount: t.amount,
      Note: t.note || '',
      Wallet: data.wallets?.find(w => w.id === t.walletId)?.name || 'Default',
      Tags: (t.tags || []).join(', '),
      Status: t.isPending ? 'Pending' : 'Cleared'
    }));
    const csv = Papa.unparse(txs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `trackxpense_transactions_${new Date().toISOString().split('T')[0]}.csv`);
  };

  // Direct JSON Full Backup Export
  const exportBackupJSON = () => {
    Haptics.light();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    saveAs(blob, `trackxpense_backup_${new Date().toISOString().split('T')[0]}.json`);
  };

  // Direct Activity Audit Log Export
  const exportAuditLog = () => {
    Haptics.light();
    const csv = AuditLogger.exportAsCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `trackxpense_audit_log_${Date.now()}.csv`);
  };

  // Web Speech API Voice Recognition
  const toggleListening = () => {
    Haptics.light();
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          setCommandText(prev => prev ? `${prev} ${transcript}` : transcript);
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const quickLogPreview = useMemo(
    () => (selectedReceipt ? null : parseQuickLogInput(commandText, data)),
    [commandText, selectedReceipt, data]
  );

  // Execute Command or Query
  const handleSendCommand = async () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }

    const text = commandText.trim();
    const receipt = selectedReceipt;
    if (!text && !receipt) return;

    Haptics.light();
    setCommandText('');
    setSelectedReceipt(null);
    setIsSearchFocused(false);

    // Helper: log parsed local items (used when AI is off or as offline fallback)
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
        extractedTx: parsed.items[0],
        loggedItems: parsed.items,
        isLogged: true,
        loggedId: loggedIds[0],
        loggedIds
      });
      return true;
    };

    // If AI is disabled: use deterministic local parser first, else open manual modal
    if (!data.settings?.enableAiParsing) {
      if (!receipt && text && logLocalQuickItems(parseQuickLogInput(text, data))) {
        return;
      }
      if (text) {
        onAddTransactionRequest(TransactionType.EXPENSE, { note: text });
      }
      return;
    }

    // AI enabled: smartly log & respond inline with RabbAi (never hijacks user to chatbot page)
    setIsAiLoading(true);
    setAiFeedback(null);

    try {
      let aiMsg: RabbAiMessage;
      if (receipt) {
        aiMsg = await sendRabbAiImageMessage(receipt, text, data);
      } else {
        aiMsg = await sendRabbAiTextMessage(text, [], data);
      }

      const rawExtracted =
        aiMsg.extractedTransactions && aiMsg.extractedTransactions.length > 0
          ? aiMsg.extractedTransactions
          : aiMsg.extractedTransaction
            ? [aiMsg.extractedTransaction]
            : [];

      const toLog = rawExtracted.filter(item => item && item.amount > 0 && item.isLogged !== false);

      // Extract any explicit #tags from user input & active Live event for expenses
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
        if (onAddTransaction) {
          onAddTransaction(newTx);
        }
      }

      if (!onAddTransaction && newTransactions.length > 0) {
        updateData({ transactions: [...newTransactions.reverse(), ...data.transactions] });
      }

      setAiFeedback({
        text: aiMsg.text,
        promptText: text,
        extractedTx: toLog[0] || aiMsg.extractedTransaction,
        loggedItems: toLog.length > 0 ? toLog : undefined,
        isLogged: toLog.length > 0,
        loggedId: loggedIds[0],
        loggedIds: loggedIds.length > 0 ? loggedIds : undefined
      });
    } catch {
      // Offline / API fallback: try deterministic local parser before showing error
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
    const idsToRemove = new Set<string>([
      ...(aiFeedback?.loggedIds || []),
      ...(aiFeedback?.loggedId ? [aiFeedback.loggedId] : [])
    ]);
    if (idsToRemove.size > 0) {
      updateData({
        transactions: data.transactions.filter(t => !idsToRemove.has(t.id))
      });
      setAiFeedback(prev => prev ? { ...prev, isLogged: false } : null);
    }
  };

  const highlightMatch = (text: string, query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return text;
    const index = text.toLowerCase().indexOf(trimmed.toLowerCase());
    if (index === -1) return text;
    
    const before = text.slice(0, index);
    const match = text.slice(index, index + trimmed.length);
    const after = text.slice(index + trimmed.length);

    return <span>{before}<span className="text-[#ff9f43] bg-[#7a3800]/40 rounded-[2px] font-medium">{match}</span>{after}</span>;
  };

  // Complete Registry of all TrackXpense Components, Views, Settings & Direct Actions
  const allComponents = useMemo(() => [
    // ── Primary Financial Views ──
    {
      id: 'dashboard',
      label: 'Dashboard',
      subtitle: 'Financial Overview & Metrics',
      category: 'Views',
      icon: LayoutGrid,
      keywords: ['dashboard', 'home', 'overview', 'runway', 'metrics', 'summary', 'health', 'net worth', 'main'],
      action: () => { setView('dashboard'); setIsSearchFocused(false); }
    },
    {
      id: 'history',
      label: 'Transactions',
      subtitle: 'Ledger & Spending Records',
      category: 'Views',
      icon: Activity,
      keywords: ['transactions', 'ledger', 'history', 'expenses', 'income', 'records', 'spending', 'payments', 'entries'],
      action: () => { setView('history'); setIsSearchFocused(false); }
    },
    {
      id: 'analytics',
      label: 'Analytics',
      subtitle: 'Reports & spending trends',
      category: 'Views',
      icon: TrendingUp,
      keywords: ['analytics', 'reports', 'charts', 'trends', 'insights', 'spending breakdown', 'graphs', 'visuals'],
      action: () => { setView('analytics'); setIsSearchFocused(false); }
    },
    {
      id: 'control',
      label: 'Budgets',
      subtitle: 'Category limits & thresholds',
      category: 'Views',
      icon: Sliders,
      keywords: ['budgets', 'categories', 'limits', 'control', 'thresholds', 'allocations', 'spending limit'],
      action: () => { setView('control'); setIsSearchFocused(false); }
    },
    {
      id: 'debts',
      label: 'Debts & loans',
      subtitle: 'Lent, borrowed & IOUs',
      category: 'Views',
      icon: HandCoins,
      keywords: ['debts', 'loans', 'lent', 'borrowed', 'credit', 'iou', 'liabilities', 'payback', 'borrow'],
      action: () => { setView('debts'); setIsSearchFocused(false); }
    },
    {
      id: 'provisions',
      label: 'Upcoming expenses',
      subtitle: 'Bills & provisions calendar',
      category: 'Views',
      icon: Calendar,
      keywords: ['provisions', 'bills', 'upcoming', 'scheduled', 'reminders', 'fixed costs', 'rent', 'utilities'],
      action: () => { setView('provisions'); setIsSearchFocused(false); }
    },
    {
      id: 'subscriptions',
      label: 'Subscriptions',
      subtitle: 'Recurring charges & SaaS',
      category: 'Views',
      icon: SpotifyIcon,
      keywords: ['subscriptions', 'recurring', 'netflix', 'spotify', 'saas', 'monthly charges', 'memberships'],
      action: () => { setView('subscriptions'); setIsSearchFocused(false); }
    },
    {
      id: 'rabbai',
      label: 'RabbAI assistant',
      subtitle: 'AI financial intelligence & copilot',
      category: 'AI & Tools',
      icon: Sparkle,
      keywords: ['rabbai', 'ai', 'assistant', 'chat', 'copilot', 'advisor', 'intelligence', 'ask ai', 'prompt'],
      action: () => { setView('rabbai'); setIsSearchFocused(false); }
    },

    // ── Data Management & Export (Direct Actions) ──
    {
      id: 'export-csv',
      label: 'Export transactions (CSV)',
      subtitle: 'Download ledger spreadsheet (.csv)',
      category: 'Data & backup',
      icon: ArrowDownRight,
      keywords: ['export', 'export csv', 'csv', 'spreadsheet', 'download csv', 'download ledger', 'excel', 'export transactions'],
      action: () => {
        exportTransactionsCSV();
        setIsSearchFocused(false);
      }
    },
    {
      id: 'export-json',
      label: 'Export full backup (JSON)',
      subtitle: 'Complete database backup (.json)',
      category: 'Data & backup',
      icon: Database,
      keywords: ['export json', 'json backup', 'download backup', 'full backup', 'export data', 'backup database', 'save backup'],
      action: () => {
        exportBackupJSON();
        setIsSearchFocused(false);
      }
    },
    {
      id: 'export-log',
      label: 'Export activity log',
      subtitle: 'Security & audit trail (.csv)',
      category: 'Data & backup',
      icon: ClockCounterClockwise,
      keywords: ['export log', 'audit log', 'activity log', 'security log', 'download log', 'audit trail'],
      action: () => {
        exportAuditLog();
        setIsSearchFocused(false);
      }
    },
    {
      id: 'restore-backup',
      label: 'Restore backup',
      subtitle: 'Import JSON database file',
      category: 'Data & backup',
      icon: ArrowUpRight,
      keywords: ['restore', 'import', 'restore backup', 'import backup', 'upload backup', 'recover data'],
      action: () => {
        jsonImportInputRef.current?.click();
        setIsSearchFocused(false);
      }
    },

    // ── Settings & Management ──
    {
      id: 'settings-backup',
      label: 'Data & backup settings',
      subtitle: 'Manage exports, sync & storage',
      category: 'Settings',
      icon: SlidersHorizontal,
      keywords: ['data', 'backup', 'export settings', 'import settings', 'data security', 'sync', 'storage', 'data management'],
      action: () => { setView('identity'); setIsSearchFocused(false); }
    },
    {
      id: 'settings-profile',
      label: 'Profile & settings',
      subtitle: 'Account preferences & currency',
      category: 'Settings',
      icon: UserCircle,
      keywords: ['settings', 'profile', 'identity', 'preferences', 'currency', 'account', 'user', 'name'],
      action: () => { setView('identity'); setIsSearchFocused(false); }
    },
    {
      id: 'settings-wallets',
      label: 'Wallets & accounts',
      subtitle: 'Manage cards, cash & banks',
      category: 'Settings',
      icon: WalletIcon,
      keywords: ['wallets', 'accounts', 'cards', 'banks', 'cash', 'create wallet', 'add account', 'payment methods'],
      action: () => { setView('identity'); setIsSearchFocused(false); }
    },
    {
      id: 'policy-portal',
      label: 'Policy portal',
      subtitle: 'Expense policies & terms',
      category: 'Compliance',
      icon: ShieldCheck,
      keywords: ['policy', 'privacy', 'terms', 'security', 'compliance', 'legal', 'rules', 'gdpr'],
      action: () => { setView('policy_portal'); setIsSearchFocused(false); }
    },

    // ── Quick Actions ──
    {
      id: 'action-add',
      label: 'Add transaction',
      subtitle: 'Quick log expense or income',
      category: 'Actions',
      icon: Plus,
      keywords: ['add', 'add transaction', 'new transaction', 'log expense', 'add expense', 'record income', 'deposit'],
      action: () => { onAddTransactionRequest(TransactionType.EXPENSE); setIsSearchFocused(false); }
    },
    {
      id: 'action-receipt',
      label: 'Attach receipt image',
      subtitle: 'Upload receipt for parsing',
      category: 'Actions',
      icon: Paperclip,
      keywords: ['receipt', 'scan receipt', 'upload receipt', 'attach image', 'bill image', 'camera', 'photo'],
      action: () => { fileInputRef.current?.click(); setIsSearchFocused(false); }
    }
  ], [data, updateData, setView, onAddTransactionRequest]);

  const filteredComponents = useMemo(() => {
    const q = commandText.trim().toLowerCase();
    if (!q) {
      // Default resting state: 5 primary recents
      return allComponents.slice(0, 5);
    }
    return allComponents.filter(item =>
      item.label.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.keywords && item.keywords.some(k => k.toLowerCase().includes(q)))
    );
  }, [allComponents, commandText]);

  const filteredWallets = useMemo(() => {
    const q = commandText.trim().toLowerCase();
    if (!q) return data.wallets;
    return data.wallets.filter((w: Wallet) => w.name.toLowerCase().includes(q));
  }, [data.wallets, commandText]);

  const recentFourTransactions = useMemo(() => {
    return walletTransactions.slice(0, 4);
  }, [walletTransactions]);

  return (
    <div className="space-y-6 sm:space-y-7 pb-2 animate-in fade-in duration-500 w-full max-w-5xl mx-auto">
      
      {/* Hidden File Input for Receipt Attachment */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        onChange={handleReceiptUpload}
        className="hidden"
      />

      {/* Hidden File Input for JSON Restore / Import */}
      <input
        type="file"
        ref={jsonImportInputRef}
        accept=".json"
        onChange={handleJsonImport}
        className="hidden"
      />

      {/* ========================================================================= */}
      {/* CLOUDFLARE HERO SECTION: Title (NO pills) + Universal Centered Bar        */}
      {/* Orchestrated Entrance: Compose box pops first, title slides UP, rest DOWN */}
      {/* ========================================================================= */}
      <div className={`w-full max-w-4xl mx-auto flex flex-col items-center justify-center pt-2 sm:pt-4 md:pt-8 pb-0 space-y-3 sm:space-y-4 relative ${isSearchFocused ? 'z-50' : 'z-30'}`}>
        
        {/* Clean, Direct Heading (Transitions UP on reload) */}
        <h1 className="animate-hero-text-up text-[20px] sm:text-[26px] md:text-[30px] font-medium text-[var(--text-primary)] text-center">
          {heroGreeting}
        </h1>

        {/* Smart Search & Command Box with Suggestions (Cloudflare Technical Exact Layout) */}
        <div ref={searchBoxRef} className={`animate-hero-compose w-full relative ${isSearchFocused ? 'z-50' : 'z-40'}`}>
          
          {/* Selected Receipt Image Preview */}
          {selectedReceipt && (
            <div className="relative inline-block mb-2">
              <img src={selectedReceipt} alt="Receipt preview" className="w-14 h-14 object-cover rounded-[6px] border border-[var(--border-default)] shadow-xs" />
              <button
                onClick={() => setSelectedReceipt(null)}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-black/80 rounded-full text-white flex items-center justify-center hover:bg-red-500 transition-colors cursor-pointer"
              >
                <X size={10} />
              </button>
            </div>
          )}

          {/* Top Standalone Search Bar (Matches Cloudflare: h-40px, rounded-8px, crisp 1px border, balanced toolbar) */}
          <div 
            className={`w-full h-[40px] pl-3 pr-2 flex items-center gap-2 rounded-[8px] bg-[#000000] border transition-colors ${
              isSearchFocused 
                ? 'border-[#383838]' 
                : 'border-[#1e1e1e] hover:border-[#2a2a2a]'
            }`}
          >
            {/* Search Icon */}
            <Search size={16} strokeWidth={1.5} className="text-[#a0a0a0] shrink-0" />

            {/* Single-Line Smart Search Input */}
            <input
              ref={searchInputRef}
              type="text"
              value={commandText}
              onChange={handleCommandChange}
              onFocus={() => setIsSearchFocused(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (commandText.trim() || selectedReceipt) {
                    handleSendCommand();
                  }
                } else if (e.key === 'Escape') {
                  setIsSearchFocused(false);
                  searchInputRef.current?.blur();
                }
              }}
              placeholder="Search"
              className="input-reset flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] font-normal text-white placeholder:text-[#a1a1a1] leading-normal py-0.5"
              style={{ border: 'none', outline: 'none', boxShadow: 'none', background: 'transparent' }}
            />

            {/* Right Toolbar Controls (Receipt, Mic, Esc/Ctrl K, Log) - Perfectly Sized & Centered */}
            <div className="flex items-center gap-1.5 shrink-0">
              {Boolean(data.settings?.enableAiParsing) && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-[24px] px-1.5 rounded-[5px] text-[#a1a1a1] hover:text-white hover:bg-[#262626] transition-colors flex items-center gap-1 text-[11px] cursor-pointer shrink-0"
                    title="Attach receipt image"
                  >
                    <Paperclip size={13} strokeWidth={1.5} className="text-[#a0a0a0]" />
                    <span className="hidden sm:inline">Receipt</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleListening}
                    className={`h-[24px] w-[24px] rounded-[5px] flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                      isListening
                        ? 'bg-red-500/20 text-red-400 animate-pulse border border-red-500/40'
                        : 'text-[#a0a0a0] hover:text-white hover:bg-[#262626]'
                    }`}
                    title={isListening ? 'Listening... click to stop' : 'Click to speak'}
                  >
                    <Microphone size={13} strokeWidth={1.5} />
                  </button>
                </>
              )}

              {/* Keyboard Shortcut Pill or Clear */}
              {commandText ? (
                <button
                  type="button"
                  onClick={() => { setCommandText(''); setIsSearchFocused(false); }}
                  className="h-[22px] px-1.5 text-[10px] text-[#a1a1a1] hover:text-white rounded bg-[#18181a] border border-[#1e1e1e] cursor-pointer shrink-0 flex items-center justify-center"
                  title="Clear search"
                >
                  <span>Esc</span>
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#18181a] border border-[#1e1e1e] text-[#a1a1a1] select-none shrink-0">
                  Ctrl K
                </kbd>
              )}

              {/* Send / Log Button - Precision Nested Inside Box Without Overflow */}
              <button
                type="button"
                onClick={handleSendCommand}
                disabled={(!commandText.trim() && !selectedReceipt) || isAiLoading}
                className="h-[26px] px-2.5 rounded-[5px] bg-[#E3993D] hover:bg-[#f3a447] text-black font-medium text-[11px] flex items-center gap-1 transition-all duration-150 disabled:opacity-30 disabled:hover:bg-[#E3993D] disabled:cursor-not-allowed cursor-pointer shrink-0 select-none shadow-xs active:scale-[0.98]"
                title="Submit command"
              >
                <span>Log</span>
                <ArrowUp size={11} weight="bold" />
              </button>
            </div>
          </div>

          {/* Suggestions Dropdown Card (Matches Cloudflare Image 2: mt-1.5, fill #0f0f0f, outline #1e1e1e, rounded-10px) */}
          {isSearchFocused && (
            <div
              style={{ backgroundColor: '#0f0f0f', borderColor: '#1e1e1e' }}
              className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[#0f0f0f] border border-[#1e1e1e] rounded-[10px] shadow-[0_20px_60px_rgba(0,0,0,0.95)] animate-in fade-in zoom-in-95 duration-100 overflow-hidden"
            >
              <div className="max-h-[340px] overflow-y-auto space-y-1.5 p-1.5 pr-1 scrollbar-thin">
                
                {/* 1. Actions / Dynamic Query or Instant Quick-Log Preview */}
                {commandText.trim() && (
                  <div>
                    <div className="px-3 pt-1 pb-1 text-[12px] font-medium text-[#a1a1a1] flex items-center justify-between">
                      <span>
                        {data.settings?.enableAiParsing
                          ? 'Smart log with RabbAi'
                          : quickLogPreview
                            ? `Quick log (${quickLogPreview.items.length} ${quickLogPreview.items.length === 1 ? 'item' : 'items'})`
                            : 'Actions'}
                      </span>
                      {quickLogPreview && (
                        <span className="font-mono text-[11px] text-[#E3993D]">
                          Total {formatMoney(quickLogPreview.totalAmount, currency)}
                        </span>
                      )}
                    </div>
                    <div
                      onClick={handleSendCommand}
                      className="px-3 py-2 flex items-center justify-between rounded-[6px] hover:bg-[#262626] cursor-pointer text-[#f4f4f5] transition-colors group"
                    >
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ArrowUp size={15} className="text-[#E3993D] shrink-0" weight="bold" />
                          {quickLogPreview ? (
                            <span className="truncate text-[13.5px] text-[#f4f4f5]">
                              Press Enter to log{' '}
                              <span className="text-white font-medium">
                                {quickLogPreview.items.length === 1
                                  ? `${quickLogPreview.items[0].description} (${quickLogPreview.items[0].type === TransactionType.INCOME ? '+' : ''}${formatMoney(quickLogPreview.items[0].amount, currency)})`
                                  : `${quickLogPreview.items.length} transactions`}
                              </span>
                              {quickLogPreview.matchedEventName && (
                                <span className="ml-1.5 text-[11px] text-[#E3993D]">
                                  · {quickLogPreview.matchedEventName}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="truncate text-[14px] text-[#f4f4f5]">
                              {data.settings?.enableAiParsing ? 'Log or ask RabbAi:' : 'Execute command:'}{' '}
                              <span className="text-white font-medium">"{commandText.trim()}"</span>
                            </span>
                          )}
                        </div>
                        {quickLogPreview && (
                          <div className="flex flex-wrap items-center gap-1.5 pl-6">
                            {quickLogPreview.items.map((item, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[5px] bg-[#1a1a1e] border border-[#2a2a30] text-[#d4d4d8]"
                              >
                                <span className="text-white font-medium">{item.description}</span>
                                <span className="text-[#71717a]">·</span>
                                <span className="text-[#a1a1aa]">{item.category}</span>
                                <span className={`font-mono ${item.type === TransactionType.INCOME ? 'text-[var(--status-success-fg)]' : 'text-[#E3993D]'}`}>
                                  {item.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(item.amount, currency)}
                                </span>
                              </span>
                            ))}
                            {quickLogPreview.tags.map(tag => (
                              <span
                                key={tag}
                                className="inline-flex items-center text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-[#E3993D]/15 text-[#E3993D]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <ArrowRight size={13} strokeWidth={1.5} className="text-[#a0a0a0] group-hover:text-white opacity-0 group-hover:opacity-100 transition-all shrink-0 ml-2" />
                    </div>
                  </div>
                )}

                {/* 2. Components & Navigation List (Lists Every Component, View & Export Action in TrackXpense) */}
                {filteredComponents.length > 0 && (
                  <div>
                    <div className="px-3 pt-1 pb-1 text-[12px] font-medium text-[#a1a1a1]">
                      {commandText.trim() ? 'Components & Actions' : 'Recents'}
                    </div>
                    <div className="space-y-0.5">
                      {filteredComponents.map((item, idx) => {
                        const Icon = item.icon;
                        const isFirst = idx === 0 && !commandText.trim();
                        return (
                          <div
                            key={item.id}
                            onClick={item.action}
                            className={`h-[36px] px-3 flex items-center justify-between rounded-[6px] hover:bg-[#262626] cursor-pointer text-[#f4f4f5] transition-colors group ${
                              isFirst ? 'bg-[#262626]' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon size={16} strokeWidth={1.5} className="text-[#a0a0a0] group-hover:text-white shrink-0 transition-colors" />
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="text-[14px] font-normal text-[#f4f4f5]">{highlightMatch(item.label, commandText)}</span>
                                {item.subtitle && (
                                  <span className="text-[13px] text-[#a1a1a1]">— {item.subtitle}</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              {item.category && commandText.trim() && (
                                <span className="text-[10.5px] font-mono text-[#71717a] hidden sm:inline">
                                  {item.category}
                                </span>
                              )}
                              <ArrowRight size={13} strokeWidth={1.5} className={`text-[#a0a0a0] group-hover:text-white transition-all shrink-0 ${isFirst ? 'opacity-100 text-white' : 'opacity-0 group-hover:opacity-100'}`} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 3. Wallets List (Filtered by query or shown completely when query is empty) */}
                {filteredWallets.length > 0 && (
                  <div>
                    <div className="px-3 pt-1.5 pb-1 text-[12px] font-medium text-[#a1a1a1]">
                      Wallets
                    </div>
                    <div className="space-y-0.5">
                      {filteredWallets.map((w: Wallet) => {
                        const isActive = w.id === data.currentWalletId;
                        const wBal = data.transactions
                          .filter(t => t.walletId === w.id)
                          .reduce((sum, t) => sum + (t.type === TransactionType.INCOME ? t.amount : -t.amount), 0);
                        return (
                          <div
                            key={w.id}
                            onClick={() => {
                              updateData({ currentWalletId: w.id });
                              setIsSearchFocused(false);
                            }}
                            className={`h-[36px] px-3 flex items-center justify-between rounded-[6px] hover:bg-[#262626] cursor-pointer transition-colors group ${
                              isActive ? 'bg-[#262626]/60 text-[#f4f4f5]' : 'text-[#f4f4f5]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <WalletIcon size={16} strokeWidth={1.5} className={isActive ? 'text-[#E3993D] shrink-0' : 'text-[#a0a0a0] group-hover:text-white shrink-0 transition-colors'} />
                              <span className="truncate text-[14px] font-normal">{highlightMatch(w.name, commandText)}</span>
                              {isActive && (
                                <span className="text-[9.5px] py-0.5 px-1.5 rounded-full bg-[#E3993D]/15 text-[#E3993D] font-medium">
                                  Active
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-[12px] text-[#a1a1a1] group-hover:text-[#d4d4d8]">
                                {formatMoney(wBal, currency)}
                              </span>
                              <ArrowRight size={13} strokeWidth={1.5} className="text-[#a0a0a0] group-hover:text-white opacity-0 group-hover:opacity-100 transition-all shrink-0 ml-1" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Suggestions Footer Navigation Hints (Dark lower section matching Cloudflare) */}
              <div 
                style={{ backgroundColor: '#050505', borderColor: '#1e1e1e' }}
                className="border-t border-[#1e1e1e] px-3.5 py-2 flex items-center justify-between text-[11px] text-[#a1a1a1] select-none bg-[#050505]"
              >
                <div className="hidden sm:flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#222222] font-mono text-[9px] text-[#a1a1a1]">↑</kbd>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#222222] font-mono text-[9px] text-[#a1a1a1]">↓</kbd>
                    <span className="ml-1">to navigate</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#222222] font-mono text-[9px] text-[#a1a1a1]">↵</kbd>
                    <span className="ml-1">to select</span>
                  </span>
                  {Boolean(data.settings?.enableAiParsing) && (
                    <span className="flex items-center gap-1">
                      <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#222222] font-mono text-[9px] text-[#a1a1a1]">Tab</kbd>
                      <span className="ml-1">to ask AI</span>
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10.5px] text-[#a1a1a1] ml-auto sm:ml-0">
                  {data.wallets.length} {data.wallets.length === 1 ? 'wallet' : 'wallets'}
                </div>
              </div>
            </div>
          )}

          {/* 1-Tap Quick-Log Habit Strip */}
          {oneTapHabits.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] font-medium text-[var(--text-muted)] mr-1 select-none">
                1-tap log:
              </span>
              {oneTapHabits.map(habit => (
                <button
                  key={habit.id}
                  type="button"
                  onClick={() => handleOneTapHabit(habit)}
                  className="inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-default)] hover:border-[var(--border-active)] hover:bg-[var(--bg-surface-hover)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  title={habit.amount !== null ? `1-tap log ${habit.label} (${formatMoney(habit.amount, currency)})` : `Quick log ${habit.label}`}
                >
                  <Plus size={11} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
                  <span className="truncate max-w-[120px]">{habit.label}</span>
                  {habit.amount !== null && (
                    <span className="font-mono text-[11px] text-[var(--text-primary)]">
                      {formatMoney(habit.amount, currency)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Feedback Card */}
          {isAiLoading && (
            <div 
              style={{ backgroundColor: '#121216' }}
              className="p-2.5 rounded-[8px] bg-[#121216] border border-[var(--border-default)] flex items-center gap-2.5 text-[12px] text-[var(--text-secondary)] animate-in fade-in"
            >
              <CoinFlipLoader size={18} />
              <span>RabbAi is thinking...</span>
            </div>
          )}

          {aiFeedback && !isAiLoading && (
            <div className="p-3 rounded-[8px] bg-[var(--bg-surface)] border border-[var(--border-default)] space-y-2 animate-in fade-in">
              <div className="flex items-start justify-between">
                <div className="text-[12.5px] text-[var(--text-primary)] leading-relaxed">
                  {aiFeedback.text}
                </div>
                <button 
                  onClick={() => setAiFeedback(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>

              {(aiFeedback.loggedItems && aiFeedback.loggedItems.length > 0) ? (
                <div className="pt-2 border-t border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {aiFeedback.loggedItems.map((item, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-[var(--bg-subtle)] border border-[var(--border-default)]"
                      >
                        <span className={`font-mono font-semibold ${
                          item.type === TransactionType.INCOME ? 'text-[var(--status-success-fg)]' : 'text-[var(--text-primary)]'
                        }`}>
                          {item.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(item.amount, currency)}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--accent)] font-medium">{item.category}</span>
                        <span className="text-[var(--text-secondary)] truncate max-w-[140px]">{item.description}</span>
                      </span>
                    ))}
                  </div>
                  {aiFeedback.isLogged && (
                    <div className="flex items-center gap-2 ml-auto">
                      <span className="text-emerald-400 font-medium flex items-center gap-1 text-[11px]">
                        ✓ Recorded
                      </span>
                      <button 
                        onClick={handleUndoLog}
                        className="text-[11px] text-[var(--text-muted)] hover:text-red-400 transition-colors cursor-pointer"
                      >
                        Undo{aiFeedback.loggedItems.length > 1 ? ` all (${aiFeedback.loggedItems.length})` : ''}
                      </button>
                    </div>
                  )}
                </div>
              ) : aiFeedback.extractedTx ? (
                <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-between text-[12px]">
                  <div className="flex items-center gap-2">
                    <span className={`font-mono font-semibold ${
                      aiFeedback.extractedTx.type === TransactionType.INCOME ? 'text-[var(--status-success-fg)]' : 'text-[var(--text-primary)]'
                    }`}>
                      {aiFeedback.extractedTx.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(aiFeedback.extractedTx.amount, currency)}
                    </span>
                    <span className="text-[var(--text-secondary)]">•</span>
                    <span className="text-[var(--accent)] font-medium">{aiFeedback.extractedTx.category}</span>
                  </div>
                  {aiFeedback.isLogged && (
                    <div className="flex items-center gap-2">
                      <span className="text-emerald-400 font-medium flex items-center gap-1 text-[11px]">
                        ✓ Recorded
                      </span>
                      <button 
                        onClick={handleUndoLog}
                        className="text-[11px] text-[var(--text-muted)] hover:text-red-400 transition-colors cursor-pointer"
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
                    <ArrowRight size={11} strokeWidth={1.5} />
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* LOWER CONTENT: Transitions DOWN on reload                                 */}
      {/* ========================================================================= */}
      <div className="animate-hero-bottom-down flex flex-col gap-6 sm:gap-7 relative z-10">
        
        {/* Phase 1: Active Event / Day Mode Context Strip */}
        <ActiveEventBanner
          data={data}
          updateData={updateData}
          formatMoney={formatMoney}
          currencySymbol={currency}
          onOpenEvents={onOpenEvents || (() => setView('events'))}
        />

        {/* CLOUDFLARE 3-COLUMN LOOK: Status | Actions | Recents List */}
        {/* Free-standing, no outside cards, uniform 4-row fixed height */}
        <div ref={menuRef} className="order-2 md:order-1 grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 items-stretch">
        
          {/* Column 1: Current Status */}
          <div className="flex flex-col gap-2.5 relative">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] font-normal px-0.5">
              <div 
                onClick={() => setView('analytics')}
                className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>Status</span>
                <CaretRight size={12} strokeWidth={1.5} />
              </div>
              <button
                type="button"
                onClick={() => setActiveMenu(activeMenu === 'status' ? null : 'status')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] transition-colors cursor-pointer"
                title="Status options"
              >
                <DotsThree size={16} weight="bold" />
              </button>
            </div>

            {/* Status Context Menu */}
            {activeMenu === 'status' && (
              <div 
                style={{ backgroundColor: '#121216' }}
                className="absolute right-0 top-7 z-50 w-52 bg-[#121216] border border-[var(--border-default)] rounded-[6px] shadow-[0_12px_32px_rgba(0,0,0,0.8)] p-1 text-[12px] animate-in fade-in zoom-in-95 duration-100"
              >
                <button
                  type="button"
                  onClick={() => { setView('analytics'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <ChartLineUp size={13} strokeWidth={1.5} />
                  <span>View full analytics</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setView('control'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <SlidersHorizontal size={13} strokeWidth={1.5} />
                  <span>Manage budget caps</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setView('control'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <WalletIcon size={13} strokeWidth={1.5} />
                  <span>Manage wallets</span>
                </button>
              </div>
            )}

            {/* Hairline Status Rows (Fixed 4-row height: 4 × 40px = 160px) */}
            <div className="divide-y divide-[var(--border-default)] h-[160px] flex flex-col">
              {/* Row 1: Active Wallet Balance */}
              <div 
                onClick={() => setView('control')}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <WalletIcon size={14} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    {currentWallet?.name || 'Main Wallet'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11.5px] text-[var(--text-primary)] font-medium">
                    {formatMoney(balance, currency)}
                  </span>
                  <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
                </div>
              </div>

              {/* Row 2: Daily Budget Status */}
              <div 
                onClick={() => setView('control')}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${isOverBudget ? 'bg-[var(--status-error-fg)]' : 'bg-[var(--status-success-fg)]'}`} />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Daily Budget
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`font-mono text-[11.5px] font-medium ${isOverBudget ? 'text-[var(--status-error-fg)]' : 'text-[var(--text-secondary)]'}`}>
                    {dailyLimit > 0 ? (isOverBudget ? 'Exceeded' : `${Math.round(dailyProgress)}% used`) : 'No limit'}
                  </span>
                  <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
                </div>
              </div>

              {/* Row 3: 30-Day Runway */}
              <div 
                onClick={() => setView('analytics')}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <span className="w-2 h-2 rounded-full shrink-0 bg-sky-400" />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Runway Outlook
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11.5px] text-[var(--text-secondary)]">
                    {balance <= 0 ? '0d runway' : (!isFinite(runwayDays) || runwayDays >= 365) ? '365+d runway' : `${runwayDays}d runway`}
                  </span>
                  <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
                </div>
              </div>

              {/* Row 4: Future Liabilities */}
              <div 
                onClick={() => setView('provisions')}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <span className="w-2 h-2 rounded-full shrink-0 bg-amber-400" />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Upcoming 30d
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11.5px] text-[var(--text-secondary)]">
                    {formatMoney(futureLiability, currency)}
                  </span>
                  <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)]" />
                </div>
              </div>
            </div>

            {/* Cloudflare-style ghost bordered button */}
            <button
              onClick={() => setView('control')}
              className="w-full mt-auto py-2 px-3 rounded-[6px] border border-[var(--border-default)] hover:border-[var(--border-active)] hover:bg-[var(--bg-surface-hover)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <SlidersHorizontal size={13} strokeWidth={1.5} />
              <span>Configure budget</span>
            </button>
          </div>

          {/* Column 2: Actions */}
          <div className="flex flex-col gap-2.5 relative">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] font-normal px-0.5">
              <div 
                onClick={() => onAddTransactionRequest(TransactionType.EXPENSE)}
                className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>Actions</span>
                <CaretRight size={12} strokeWidth={1.5} />
              </div>
              <button
                type="button"
                onClick={() => setActiveMenu(activeMenu === 'actions' ? null : 'actions')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] transition-colors cursor-pointer"
                title="Action options"
              >
                <DotsThree size={16} weight="bold" />
              </button>
            </div>

            {/* Actions Context Menu */}
            {activeMenu === 'actions' && (
              <div 
                style={{ backgroundColor: '#121216' }}
                className="absolute right-0 top-7 z-50 w-52 bg-[#121216] border border-[var(--border-default)] rounded-[6px] shadow-[0_12px_32px_rgba(0,0,0,0.8)] p-1 text-[12px] animate-in fade-in zoom-in-95 duration-100"
              >
                <button
                  type="button"
                  onClick={() => { setView('history'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <ClockCounterClockwise size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>View transactions</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setView('subscriptions'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <Calendar size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>Subscriptions</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setView('control'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <Sliders size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>Configure budgets</span>
                </button>
                <button
                  type="button"
                  onClick={() => { exportTransactionsCSV(); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <FileText size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>Export ledger (CSV)</span>
                </button>
              </div>
            )}

            {/* Hairline Action Rows (Fixed 4-row height: 4 × 40px = 160px) */}
            <div className="divide-y divide-[var(--border-default)] h-[160px] flex flex-col">
              <div
                onClick={() => onAddTransactionRequest(TransactionType.EXPENSE)}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <Plus size={14} className="text-[var(--status-error-fg)] shrink-0" strokeWidth={1.5} />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Log an expense
                  </span>
                </div>
                <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
              </div>

              <div
                onClick={() => onAddTransactionRequest(TransactionType.INCOME)}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <ArrowUpRight size={14} className="text-[var(--status-success-fg)] shrink-0" strokeWidth={1.5} />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Log income
                  </span>
                </div>
                <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <Paperclip size={14} className="text-[#fdba74] shrink-0" strokeWidth={1.5} />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Scan receipt
                  </span>
                </div>
                <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
              </div>

              <div
                onClick={() => setIsSimOpen(true)}
                className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <Lightning size={14} className="text-[var(--status-warning-fg)] shrink-0" strokeWidth={1.5} />
                  <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                    Simulate scenario
                  </span>
                </div>
                <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
              </div>
            </div>

            {/* Cloudflare-style ghost bordered button */}
            <button
              onClick={() => onAddTransactionRequest(TransactionType.EXPENSE)}
              className="w-full mt-auto py-2 px-3 rounded-[6px] border border-[var(--border-default)] hover:border-[var(--border-active)] hover:bg-[var(--bg-surface-hover)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={13} strokeWidth={1.5} />
              <span>Record transaction</span>
            </button>
          </div>

          {/* Column 3: Recents (Income & Expense) */}
          <div className="flex flex-col gap-2.5 relative">
            <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] font-normal px-0.5">
              <div 
                onClick={() => setView('history')}
                className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>Recents</span>
                <CaretRight size={12} strokeWidth={1.5} />
              </div>
              <button
                type="button"
                onClick={() => setActiveMenu(activeMenu === 'recents' ? null : 'recents')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] transition-colors cursor-pointer"
                title="Recents options"
              >
                <DotsThree size={16} weight="bold" />
              </button>
            </div>

            {/* Recents Context Menu */}
            {activeMenu === 'recents' && (
              <div 
                style={{ backgroundColor: '#121216' }}
                className="absolute right-0 top-7 z-50 w-52 bg-[#121216] border border-[var(--border-default)] rounded-[6px] shadow-[0_12px_32px_rgba(0,0,0,0.8)] p-1 text-[12px] animate-in fade-in zoom-in-95 duration-100"
              >
                <button
                  type="button"
                  onClick={() => { setView('history'); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <ClockCounterClockwise size={13} strokeWidth={1.5} />
                  <span>View full history</span>
                </button>
                <button
                  type="button"
                  onClick={() => { onAddTransactionRequest(TransactionType.EXPENSE); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <Plus size={13} strokeWidth={1.5} />
                  <span>Log expense</span>
                </button>
                <button
                  type="button"
                  onClick={() => { onAddTransactionRequest(TransactionType.INCOME); setActiveMenu(null); }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer transition-colors"
                >
                  <ArrowUpRight size={13} strokeWidth={1.5} />
                  <span>Log income</span>
                </button>
              </div>
            )}

            {/* Hairline Recent Transactions (Fixed 4-row height: 4 × 40px = 160px) */}
            <div className="divide-y divide-[var(--border-default)] h-[160px] flex flex-col">
              {recentFourTransactions.length > 0 ? (
                recentFourTransactions.map(tx => {
                  const isExp = tx.type === TransactionType.EXPENSE;
                  return (
                    <div
                      key={tx.id}
                      onClick={() => onEditTransaction(tx)}
                      className="h-[40px] flex items-center justify-between px-1 hover:bg-[var(--bg-surface-hover)]/60 text-[12.5px] cursor-pointer group transition-colors shrink-0"
                    >
                      <div className="flex items-center gap-2 min-w-0 pr-2">
                        <ClockCounterClockwise size={14} className="text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                        <span className="text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate font-normal">
                          {tx.category} / <span className="text-[var(--text-primary)] font-medium">{tx.note || (isExp ? 'Expense' : 'Income')}</span>
                        </span>
                        {(tx.tags || []).slice(0, 1).map(tg => (
                          <span
                            key={tg}
                            className="hidden sm:inline-flex shrink-0 px-1.5 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[10px] font-mono text-[var(--text-muted)]"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-mono text-[11.5px] font-medium ${isExp ? 'text-[var(--text-primary)]' : 'text-[var(--status-success-fg)]'}`}>
                          {isExp ? '-' : '+'}{formatMoney(tx.amount, currency)}
                        </span>
                        <CaretRight size={11} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0" />
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="flex-1 flex items-center justify-center text-[12px] text-[var(--text-muted)]">
                  No recent activity.
                </div>
              )}
            </div>

            {/* Cloudflare-style ghost bordered button */}
            <button
              onClick={() => setView('history')}
              className="w-full mt-auto py-2 px-3 rounded-[6px] border border-[var(--border-default)] hover:border-[var(--border-active)] hover:bg-[var(--bg-surface-hover)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ClockCounterClockwise size={13} strokeWidth={1.5} />
              <span>View all transactions</span>
            </button>
          </div>

        </div>

      {/* Budget Alerts if any */}
      {budgetAlerts.length > 0 && (
        <BudgetAlerts budgetAlerts={budgetAlerts} data={data} formatMoney={formatMoney} />
      )}
      </div>

      {/* Simulator Module */}
      <SimulationModule isOpen={isSimOpen} onClose={() => setIsSimOpen(false)} data={data} />
    </div>
  );
};
