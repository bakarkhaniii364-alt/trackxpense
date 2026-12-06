import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  DotsThree,
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  ArrowClockwise,
  Sliders,
  Download,
  Calendar as CalendarIcon,
  CaretRight,
  Flag,
  ShieldCheck,
  Tag as TagIcon,
  MagnifyingGlass,
  X,
  Scissors,
  TrendDown
} from '@phosphor-icons/react';
import { AppData, Transaction, TransactionType } from '../types';
import { PredictiveEngine } from '../services/PredictiveEngine';
import { buildTimeBuckets, computeHabitSavingsAnalysis } from '../utils/habitAnalytics';
import { CloudflareDateRangePicker, DateRange } from './shared/CloudflareDateRangePicker';
import { CustomSelect } from './shared/CustomSelect';
import { SimulationModule } from './dashboard/SimulationModule';
import { Phase4InsightsSection } from './analytics/Phase4InsightsSection';
import { NoDataWave } from './shared/NoDataWave';
import { Haptics } from '../services/haptics';
import { LayerCard } from './shared/LayerCard';

interface AnalyticsProps {
  data: AppData;
  updateData?: (d: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
}

export const AnalyticsView: React.FC<AnalyticsProps> = ({ data, updateData, formatMoney }) => {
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

  const [walletScope, setWalletScope] = useState<string>(data.currentWalletId || 'ALL');
  const [eventScope, setEventScope] = useState<string>('ALL');
  const [tagFilter, setTagFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [keywordFilter, setKeywordFilter] = useState<string>('');
  const [includeOutliers, setIncludeOutliers] = useState<boolean>(false);
  const [cutPercent, setCutPercent] = useState<number>(20);
  const [appliedCapNotice, setAppliedCapNotice] = useState<string | null>(null);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [isSimOpen, setIsSimOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const currencySymbol = data.settings.currencySymbol || '$';
  const privacyMode = Boolean(data.settings.privacyMode);

  // Distinct event types (e.g., "Date & Outing", "Tour & Travel") for cross-event aggregation
  const availableEventTypes = useMemo(() => {
    const types = new Set<string>();
    (data.events || []).forEach(ev => {
      if (ev.category) types.add(ev.category);
    });
    return Array.from(types).sort();
  }, [data.events]);

  // Distinct #tags present across transactions
  const availableTags = useMemo(() => {
    const tagCounts: Record<string, number> = {};
    (data.transactions || []).forEach(t => {
      (t.tags || []).forEach(tg => {
        const clean = tg.trim().toLowerCase();
        if (clean) tagCounts[clean] = (tagCounts[clean] || 0) + 1;
      });
    });
    return Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([tg]) => tg);
  }, [data.transactions]);

  // Expense categories available for slicing
  const availableExpenseCategories = useMemo(() => {
    return (data.categories || [])
      .filter(c => c.type === TransactionType.EXPENSE && c.name !== 'Transfer')
      .map(c => c.name);
  }, [data.categories]);

  const hasActiveHabitFilters =
    eventScope !== 'ALL' ||
    tagFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    keywordFilter.trim().length > 0;

  const resetHabitFilters = () => {
    Haptics.light();
    setEventScope('ALL');
    setTagFilter('ALL');
    setCategoryFilter('ALL');
    setKeywordFilter('');
  };

  // Close context menus on click outside
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Format compact numbers (e.g. 1.1k, 25k)
  const formatCompactK = (val: number) => {
    if (privacyMode) return '••••';
    if (val === 0) return '0';
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)}k`;
    return Math.round(val).toString();
  };

  // 1. Filter transactions by Wallet, Event/Event-Type, Tag, Category, and Keyword
  const scopedTransactions = useMemo(() => {
    const eventTypePrefix = 'EVENT_TYPE:';
    const matchingEventIdsForType = eventScope.startsWith(eventTypePrefix)
      ? new Set(
          (data.events || [])
            .filter(ev => ev.category === eventScope.slice(eventTypePrefix.length))
            .map(ev => ev.id)
        )
      : null;

    const kw = keywordFilter.trim().toLowerCase();
    const excludedEventIds = new Set(
      (data.events || []).filter(e => e.excludeFromBaseline).map(e => e.id)
    );

    return data.transactions.filter((t) => {
      if (privacyMode && t.isPrivate) return false;
      if (!includeOutliers && t.type === TransactionType.EXPENSE) {
        if (t.isOutlier) return false;
        if (eventScope === 'ALL' && t.eventId && excludedEventIds.has(t.eventId)) return false;
      }
      if (walletScope !== 'ALL' && t.walletId !== walletScope) return false;
      if (eventScope === 'BASELINE' && t.eventId) return false;
      if (eventScope === 'EVENTS_ONLY' && !t.eventId) return false;
      if (matchingEventIdsForType) {
        if (!t.eventId || !matchingEventIdsForType.has(t.eventId)) return false;
      } else if (eventScope !== 'ALL' && eventScope !== 'BASELINE' && eventScope !== 'EVENTS_ONLY') {
        if (t.eventId !== eventScope) return false;
      }
      if (tagFilter !== 'ALL') {
        const txTags = (t.tags || []).map(tg => tg.trim().toLowerCase());
        if (!txTags.includes(tagFilter)) return false;
      }
      if (categoryFilter !== 'ALL') {
        if (t.category !== categoryFilter) return false;
      }
      if (kw) {
        const haystack = `${t.note || ''} ${t.category || ''} ${(t.tags || []).join(' ')}`.toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });
  }, [data.transactions, data.events, walletScope, eventScope, tagFilter, categoryFilter, keywordFilter, privacyMode, includeOutliers]);

  // 2. Filter transactions by DateRange & Compute Time Series Points + Auto-Bucketed Trend
  const {
    filteredTransactions,
    chartPoints,
    trendBuckets,
    trendGranularity,
    rangeDiffDays,
    previousTotalExpense,
    previousTotalIncome
  } = useMemo(() => {
    const startDate = dateRange.startDate || new Date(Date.now() - 30 * 86400000);
    const endDate = dateRange.endDate ? new Date(new Date(dateRange.endDate).setHours(23, 59, 59, 999)) : new Date();

    const filtered = scopedTransactions.filter((t) => {
      const tDate = new Date(t.date);
      return tDate >= startDate && tDate <= endDate;
    });

    // Calculate duration in days
    const diffDays = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));
    const { granularity, buckets } = buildTimeBuckets(filtered, startDate, endDate);

    const points = buckets.map(b => ({
      name: b.label,
      spent: b.spent,
      income: b.income,
      count: b.count
    }));

    // Previous period for trend calculation
    const prevStartDate = new Date(startDate.getTime() - diffDays * 86400000);
    const prevEndDate = new Date(startDate.getTime());
    const prevFiltered = scopedTransactions.filter((t) => {
      const tDate = new Date(t.date);
      return tDate >= prevStartDate && tDate < prevEndDate;
    });

    const prevExp = prevFiltered
      .filter(t => t.type === TransactionType.EXPENSE)
      .reduce((sum, t) => sum + t.amount, 0);

    const prevInc = prevFiltered
      .filter(t => t.type === TransactionType.INCOME)
      .reduce((sum, t) => sum + t.amount, 0);

    return {
      filteredTransactions: filtered,
      chartPoints: points,
      trendBuckets: buckets,
      trendGranularity: granularity,
      rangeDiffDays: diffDays,
      previousTotalExpense: prevExp,
      previousTotalIncome: prevInc
    };
  }, [scopedTransactions, dateRange]);

  // Habit & "Where You Can Save" analysis for the active filtered slice
  const habitAnalysis = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === TransactionType.EXPENSE);
    const walletTxs = walletScope === 'ALL'
      ? data.transactions
      : data.transactions.filter(t => t.walletId === walletScope);
    const walletBalance =
      walletTxs.filter(t => t.type === TransactionType.INCOME).reduce((s, t) => s + t.amount, 0) -
      walletTxs.filter(t => t.type === TransactionType.EXPENSE).reduce((s, t) => s + t.amount, 0);

    return computeHabitSavingsAnalysis({
      expenses,
      events: data.events || [],
      diffDays: rangeDiffDays,
      dailyBurnRate: PredictiveEngine.getDailyBurnRate(data),
      currentBalance: walletBalance,
      cutPercent,
      formatMoney,
      currencySymbol
    });
  }, [filteredTransactions, data, walletScope, rangeDiffDays, cutPercent, formatMoney, currencySymbol]);

  // 1-click target monthly cap recommendation for the active category or top cost driver
  const capRecommendation = useMemo(() => {
    const targetStat =
      categoryFilter !== 'ALL'
        ? habitAnalysis.categoryBreakdown.find(c => c.category === categoryFilter)
        : habitAnalysis.categoryBreakdown[0];
    if (!targetStat || targetStat.amount <= 0) return null;
    const monthlyPace = (targetStat.amount / Math.max(1, rangeDiffDays)) * 30;
    const targetMonthlyCap = Math.max(1, Math.round(monthlyPace * (1 - cutPercent / 100)));
    return {
      category: targetStat.category,
      targetMonthlyCap
    };
  }, [categoryFilter, habitAnalysis.categoryBreakdown, rangeDiffDays, cutPercent]);

  const handleApplyRecommendedCap = () => {
    if (!updateData || !capRecommendation) return;
    Haptics.light();
    updateData({
      settings: {
        ...data.settings,
        budgetLimits: {
          ...(data.settings.budgetLimits || {}),
          [capRecommendation.category]: {
            limit: capRecommendation.targetMonthlyCap,
            period: 'MONTHLY'
          }
        }
      }
    });
    setAppliedCapNotice(
      `Monthly cap set for ${capRecommendation.category}: ${formatMoney(capRecommendation.targetMonthlyCap, currencySymbol)}/mo`
    );
    setTimeout(() => setAppliedCapNotice(null), 5000);
  };

  // 3. Compute Card Metrics
  const metrics = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === TransactionType.EXPENSE);
    const incomes = filteredTransactions.filter(t => t.type === TransactionType.INCOME);

    const totalExpense = expenses.reduce((s, t) => s + t.amount, 0);
    const totalIncome = incomes.reduce((s, t) => s + t.amount, 0);

    // Spend Trend
    let spendTrend: number | null = null;
    if (previousTotalExpense > 0) {
      spendTrend = Math.round(((totalExpense - previousTotalExpense) / previousTotalExpense) * 100);
    } else if (totalExpense > 0) {
      spendTrend = 100;
    }

    // Active Liabilities
    const totalLiabilities = (data.debts || [])
      .filter(d => !d.isSettled && d.type === 'I_OWE')
      .reduce((sum, d) => {
        const paid = (d.payments || []).reduce((s, p) => s + p.amount, 0);
        return sum + Math.max(0, d.amount - paid);
      }, 0);

    // Savings Rate
    const netSavings = totalIncome - totalExpense;
    const savingsRate = totalIncome > 0 ? Math.max(0, (netSavings / totalIncome) * 100) : 0;

    // Daily Burn
    const uniqueDays = new Set(expenses.map(t => t.date.split('T')[0]));
    const avgDailyBurn = uniqueDays.size > 0 ? (totalExpense / uniqueDays.size) : 0;

    // Runway
    const currentBalance = totalIncome - totalExpense;
    const runwayDays = PredictiveEngine.getRunwayDays(data, currentBalance);

    return {
      totalExpense,
      totalIncome,
      spendTrend,
      totalLiabilities,
      savingsRate,
      avgDailyBurn,
      runwayDays,
      hasExpenseData: totalExpense > 0 && chartPoints.some(p => p.spent > 0),
      hasIncomeData: totalIncome > 0 && chartPoints.some(p => p.income > 0),
      hasLiabilityData: totalLiabilities > 0,
      hasSavingsData: savingsRate > 0,
      hasBurnData: avgDailyBurn > 0,
      hasRunwayData: isFinite(runwayDays) && runwayDays > 0
    };
  }, [filteredTransactions, data, previousTotalExpense, chartPoints]);

  // Export CSV Handler
  const handleExportCSV = useCallback(() => {
    Haptics.light();
    const headers = ['Date', 'Type', 'Category', 'Amount', 'WalletId', 'Note'];
    const rows = filteredTransactions.map((t) => [
      t.date,
      t.type,
      `"${t.category || ''}"`,
      t.amount,
      t.walletId,
      `"${(t.note || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `trackxpense_analytics_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [filteredTransactions]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 500);
  };

  return (
    <div ref={menuRef} className="space-y-4 max-w-6xl mx-auto pb-16 animate-in fade-in duration-300 select-none">
      
      {/* ========================================================================= */}
      {/* HEADER: 'Analytics' on left, Cloudflare Controls on right                 */}
      {/* ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <h1 className="text-[20px] font-semibold text-[var(--text-primary)]">
          Analytics
        </h1>

        <div className="flex items-center flex-wrap gap-2">
          {/* Cloudflare-Style Date Range Picker with [ 📅 Last 24h ] [ + ] [ 🔄 ] */}
          <CloudflareDateRangePicker
            value={dateRange}
            onChange={(r) => { Haptics.light(); setDateRange(r); }}
            onRefresh={handleRefresh}
          />

          {/* Event / Event-Type / Baseline Analytics Scope Selector */}
          <CustomSelect
            value={eventScope}
            onChange={(val) => { Haptics.light(); setEventScope(val); }}
            searchable={false}
            options={[
              { value: 'ALL', label: 'All activity' },
              { value: 'BASELINE', label: 'Baseline only (no events)' },
              { value: 'EVENTS_ONLY', label: 'All events combined' },
              ...availableEventTypes.map((evType) => ({
                value: `EVENT_TYPE:${evType}`,
                label: `All ${evType}`
              })),
              ...(data.events || []).map((ev) => ({
                value: ev.id,
                label: `Event: ${ev.name}`
              }))
            ]}
            size="sm"
          />

          {/* Wallet Scope Selector */}
          {data.wallets.length > 1 && (
            <CustomSelect
              value={walletScope}
              onChange={(val) => { Haptics.light(); setWalletScope(val); }}
              options={[
                { value: 'ALL', label: 'All Wallets' },
                ...data.wallets.map((w) => ({ value: w.id, label: w.name }))
              ]}
              size="sm"
            />
          )}

          {/* Export Report */}
          <button
            type="button"
            onClick={handleExportCSV}
            title="Export CSV"
            className="w-8 h-8 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-active)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Download size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Habit Slicing Bar: Category + #Tag + Keyword search */}
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <CustomSelect
          value={categoryFilter}
          onChange={(val) => { Haptics.light(); setCategoryFilter(val); }}
          options={[
            { value: 'ALL', label: 'All categories' },
            ...availableExpenseCategories.map(cat => ({ value: cat, label: cat }))
          ]}
          size="sm"
          className="w-[155px]"
        />

        <CustomSelect
          value={tagFilter}
          onChange={(val) => { Haptics.light(); setTagFilter(val); }}
          searchable={false}
          options={[
            { value: 'ALL', label: 'All #tags' },
            ...availableTags.map(tg => ({ value: tg, label: `#${tg}` }))
          ]}
          size="sm"
          className="w-[140px]"
        />

        <div className="relative flex items-center flex-1 min-w-[160px] max-w-[260px]">
          <MagnifyingGlass size={13} strokeWidth={1.5} className="absolute left-2.5 text-[var(--text-muted)] pointer-events-none" />
          <input
            type="text"
            value={keywordFilter}
            onChange={(e) => setKeywordFilter(e.target.value)}
            placeholder="Filter by note or merchant..."
            className="w-full h-[32px] pl-8 pr-7 bg-[var(--bg-surface)] border border-[var(--border-default)] focus:border-[var(--border-active)] rounded-[6px] text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors"
          />
          {keywordFilter && (
            <button
              type="button"
              onClick={() => setKeywordFilter('')}
              className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Clear keyword"
            >
              <X size={12} strokeWidth={1.5} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            Haptics.light();
            setIncludeOutliers(v => !v);
          }}
          className={`h-[32px] px-2.5 rounded-[6px] border text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            includeOutliers
              ? 'bg-[var(--accent-solid)] text-[var(--accent-text)] border-[var(--accent-solid)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]'
          }`}
          title="Toggle transaction & event outliers in charts"
        >
          <ShieldCheck size={13} strokeWidth={1.5} />
          <span>{includeOutliers ? 'Outliers: On' : 'Outliers: Off'}</span>
        </button>

        {hasActiveHabitFilters && (
          <button
            type="button"
            onClick={resetHabitFilters}
            className="h-[32px] px-2.5 rounded-[6px] border border-[var(--border-default)] hover:border-[var(--border-active)] bg-[var(--bg-surface)] text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <X size={12} strokeWidth={1.5} />
            <span>Reset filters</span>
          </button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* ROW 1: 2 Columns (50% / 50%)                                              */}
      {/* Card 1: Total Spend with Blue Peak Chart (or No Data Wave)                 */}
      {/* Card 2: Total Income with Active Curve (or No Data Wave)                   */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* ROW 1: 2 Columns (50% / 50%)                                              */}
      {/* Card 1: Total Spend with Blue Peak Chart (or No Data Wave)                 */}
      {/* Card 2: Total Income with Active Curve (or No Data Wave)                   */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-3.5">
        
        {/* 1. Total Requests / Total Spend */}
        <LayerCard className="h-[250px]">
          <LayerCard.Secondary>
            <span>Total spend</span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveMenu(activeMenu === 'spend' ? null : 'spend')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
                title="Options"
              >
                <DotsThree size={16} weight="bold" />
              </button>
              {activeMenu === 'spend' && (
                <div className="absolute right-0 top-full mt-1 w-40 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[6px] ring-1 ring-[var(--border-strong)] py-1 z-50 text-[12px]">
                  <button onClick={handleExportCSV} className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]">
                    Export dataset
                  </button>
                  <button onClick={() => setIsSimOpen(true)} className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]">
                    Simulate scenario
                  </button>
                </div>
              )}
            </div>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between p-3.5">
            {/* Readout + Trend badge */}
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono">
                {formatCompactK(metrics.totalExpense)}
              </span>
              {metrics.spendTrend !== null && (
                <span className={`inline-flex items-center text-[12px] font-medium font-mono ${
                  metrics.spendTrend <= 0 ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-warning-fg)]'
                }`}>
                  {metrics.spendTrend <= 0 ? (
                    <ArrowDownRight size={13} strokeWidth={2} className="mr-0.5" />
                  ) : (
                    <ArrowUpRight size={13} strokeWidth={2} className="mr-0.5" />
                  )}
                  {metrics.spendTrend > 0 ? `+${metrics.spendTrend}%` : `${metrics.spendTrend}%`}
                  <span className="ml-1 text-[10.5px] font-sans font-normal text-[var(--text-muted)]">vs prior</span>
                </span>
              )}
            </div>

            {/* Chart Area */}
            <div className="h-[120px] w-full">
              {metrics.hasExpenseData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartPoints} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cfOrangeSpend" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#F6821F" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#F6821F" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255, 255, 255, 0.06)" vertical={false} />
                    <XAxis dataKey="name" hide />
                    <YAxis 
                      orientation="right" 
                      tickLine={false} 
                      axisLine={false} 
                      tickCount={5}
                      tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--ds-font-mono)' }} 
                    />
                    <Tooltip 
                      contentStyle={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)', borderRadius: '6px', fontSize: '12px' }}
                      formatter={(val: any) => [formatMoney(val, currencySymbol), 'Spend']}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="spent" 
                      stroke="#F6821F" 
                      strokeWidth={2} 
                      fill="url(#cfOrangeSpend)" 
                      activeDot={{ r: 4, fill: '#F6821F', stroke: 'var(--bg-surface)', strokeWidth: 2 }} 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <NoDataWave height={120} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* 2. Worker Invocations / Total Income */}
        <LayerCard className="h-[250px]">
          <LayerCard.Secondary>
            <span>Total income</span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveMenu(activeMenu === 'income' ? null : 'income')}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
                title="Options"
              >
                <DotsThree size={16} weight="bold" />
              </button>
              {activeMenu === 'income' && (
                <div className="absolute right-0 top-full mt-1 w-40 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[6px] ring-1 ring-[var(--border-strong)] py-1 z-50 text-[12px]">
                  <button onClick={handleExportCSV} className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]">
                    Export dataset
                  </button>
                </div>
              )}
            </div>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between p-3.5">
            {/* Readout */}
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono">
                {formatCompactK(metrics.totalIncome)}
              </span>
            </div>

            {/* Chart Area */}
            <div className="h-[120px] w-full">
              {metrics.hasIncomeData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartPoints} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cfGreenIncome" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#22c55e" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#22c55e" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255, 255, 255, 0.06)" vertical={false} />
                    <XAxis dataKey="name" hide />
                    <YAxis 
                      orientation="right" 
                      tickLine={false} 
                      axisLine={false} 
                      tickCount={5}
                      tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--ds-font-mono)' }} 
                    />
                    <Tooltip 
                      contentStyle={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)', borderRadius: '6px', fontSize: '12px' }}
                      formatter={(val: any) => [formatMoney(val, currencySymbol), 'Income']}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="income" 
                      stroke="#22c55e" 
                      strokeWidth={2} 
                      fill="url(#cfGreenIncome)" 
                      activeDot={{ r: 4, fill: '#22c55e', stroke: 'var(--bg-surface)', strokeWidth: 2 }} 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <NoDataWave height={120} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

      </div>

      {/* ========================================================================= */}
      {/* ROW 2: 4 Columns (25% / 25% / 25% / 25%)                                  */}
      {/* Card 1: Workers Errors / Active Liabilities                                */}
      {/* Card 2: Cache Hit Rate / Savings Rate                                      */}
      {/* Card 3: CPU Time P90 / Daily Burn Rate                                     */}
      {/* Card 4: Build Minutes / Runway Trajectory                                  */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        
        {/* 1. Workers errors / Active liabilities */}
        <LayerCard className="h-[210px]">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Active liabilities</span>
            <button
              type="button"
              onClick={() => setActiveMenu(activeMenu === 'liab' ? null : 'liab')}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
              title="Options"
            >
              <DotsThree size={16} weight="bold" />
            </button>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between">
            <div className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono mb-2">
              {formatCompactK(metrics.totalLiabilities)}
            </div>

            <div className="h-[75px] w-full">
              {metrics.hasLiabilityData ? (
                <div className="h-full flex flex-col justify-end">
                  <div className="text-[12px] text-[var(--status-warning-fg)] mb-2 font-mono">
                    {formatMoney(metrics.totalLiabilities, currencySymbol)} unsettled
                  </div>
                  <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div className="h-full bg-[var(--status-warning-fg)] rounded-full w-3/4" />
                  </div>
                </div>
              ) : (
                <NoDataWave height={75} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* 2. Cache hit rate / Savings rate */}
        <LayerCard className="h-[210px]">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Savings rate</span>
            <button
              type="button"
              onClick={() => setActiveMenu(activeMenu === 'savings' ? null : 'savings')}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
              title="Options"
            >
              <DotsThree size={16} weight="bold" />
            </button>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between">
            <div className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono mb-2">
              {metrics.savingsRate.toFixed(2)}%
            </div>

            <div className="h-[75px] w-full">
              {metrics.hasSavingsData ? (
                <div className="h-full flex flex-col justify-end">
                  <div className="text-[12px] text-[var(--status-success-fg)] mb-2 font-mono">
                    {metrics.savingsRate.toFixed(1)}% of income saved
                  </div>
                  <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-[var(--status-success-fg)] rounded-full" 
                      style={{ width: `${Math.min(100, metrics.savingsRate)}%` }} 
                    />
                  </div>
                </div>
              ) : (
                <NoDataWave height={75} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* 3. CPU time P90 / Daily burn rate */}
        <LayerCard className="h-[210px]">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Daily burn rate</span>
            <button
              type="button"
              onClick={() => setActiveMenu(activeMenu === 'burn' ? null : 'burn')}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
              title="Options"
            >
              <DotsThree size={16} weight="bold" />
            </button>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between">
            <div className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono mb-2">
              {metrics.avgDailyBurn > 0 ? formatCompactK(metrics.avgDailyBurn) : '0'}
            </div>

            <div className="h-[75px] w-full">
              {metrics.hasBurnData ? (
                <div className="h-full flex flex-col justify-end">
                  <div className="text-[12px] text-[var(--text-secondary)] mb-2 font-mono">
                    {formatMoney(metrics.avgDailyBurn, currencySymbol)} / day
                  </div>
                  <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div className="h-full bg-sky-400 rounded-full w-2/3" />
                  </div>
                </div>
              ) : (
                <NoDataWave height={75} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* 4. Build minutes / Runway trajectory */}
        <LayerCard className="h-[210px]">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Runway trajectory</span>
            <button
              type="button"
              onClick={() => setActiveMenu(activeMenu === 'runway' ? null : 'runway')}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[4px] cursor-pointer"
              title="Options"
            >
              <DotsThree size={16} weight="bold" />
            </button>
          </LayerCard.Secondary>

          <LayerCard.Primary className="flex-1 justify-between">
            <div className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] font-mono mb-2">
              {metrics.hasRunwayData ? (metrics.runwayDays >= 365 ? '365+' : `${metrics.runwayDays}`) : '0'}
            </div>

            <div className="h-[75px] w-full">
              {metrics.hasRunwayData ? (
                <div className="h-full flex flex-col justify-end">
                  <div className="text-[12px] text-[var(--text-secondary)] mb-2 font-mono">
                    {metrics.runwayDays} days capital buffer
                  </div>
                  <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-emerald-400 rounded-full" 
                      style={{ width: `${Math.min(100, (metrics.runwayDays / 90) * 100)}%` }} 
                    />
                  </div>
                </div>
              ) : (
                <NoDataWave height={75} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

      </div>

      {/* ========================================================================= */}
      {/* PHASE 3: HABIT DECISION ENGINE (Trend Bars + Where You Can Save)          */}
      {/* ========================================================================= */}
      <div className="pt-2 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-stretch">
        {/* Time-Bucketed Spending Trend (5 cols) */}
        <LayerCard className="lg:col-span-5 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Spending cadence ({trendGranularity === 'day' ? 'daily' : trendGranularity === 'week' ? 'weekly' : 'monthly'})</span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {habitAnalysis.txCount} {habitAnalysis.txCount === 1 ? 'entry' : 'entries'}
            </span>
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1 flex flex-col justify-between gap-4">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">Slice total</div>
                <div className="text-[16px] font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                  {formatMoney(habitAnalysis.totalSpent, currencySymbol)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">Avg / entry</div>
                <div className="text-[16px] font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                  {formatMoney(habitAnalysis.avgPerTx, currencySymbol)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">
                  {habitAnalysis.avgPerEvent !== null ? 'Avg / event' : 'Events'}
                </div>
                <div className="text-[16px] font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                  {habitAnalysis.avgPerEvent !== null
                    ? formatMoney(habitAnalysis.avgPerEvent, currencySymbol)
                    : '—'}
                </div>
              </div>
            </div>

            <div className="h-[165px] w-full">
              {habitAnalysis.totalSpent > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendBuckets} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(255, 255, 255, 0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      interval="preserveStartEnd"
                      tick={{ fill: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <YAxis
                      orientation="right"
                      tickLine={false}
                      axisLine={false}
                      tickCount={4}
                      tick={{ fill: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      contentStyle={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-default)', borderRadius: '6px', fontSize: '12px' }}
                      formatter={(val: any) => [formatMoney(val, currencySymbol), 'Spent']}
                    />
                    <Bar dataKey="spent" fill="#F6821F" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <NoDataWave height={150} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* Where You Can Save & Interactive Cut-Back Simulator (7 cols) */}
        <LayerCard className="lg:col-span-7 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Scissors size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              Where you can save
            </span>
            <div className="flex items-center gap-1">
              {[10, 20, 30, 50].map(pct => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => { Haptics.light(); setCutPercent(pct); }}
                  className={`px-2 py-0.5 rounded-[5px] text-[11px] font-mono border transition-colors cursor-pointer ${
                    cutPercent === pct
                      ? 'bg-[var(--accent-solid)] text-[var(--accent-text)] border-[var(--accent-solid)] font-medium'
                      : 'border-[var(--border-default)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  -{pct}%
                </button>
              ))}
            </div>
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1 flex flex-col justify-between gap-4">
            {habitAnalysis.totalSpent > 0 ? (
              <>
                {/* Cut-Back Impact Readout */}
                <div className="grid grid-cols-3 gap-3 pb-3 border-b border-[var(--border-default)]">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">
                      Save ({cutPercent}% cut)
                    </div>
                    <div className="text-[16px] font-semibold font-mono text-[var(--status-success-fg)] mt-0.5">
                      +{formatMoney(habitAnalysis.cutSimulation.periodSaved, currencySymbol)}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">in this period</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">
                      Yearly impact
                    </div>
                    <div className="text-[16px] font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                      +{formatMoney(habitAnalysis.cutSimulation.yearlySaved, currencySymbol)}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      ~{formatMoney(habitAnalysis.cutSimulation.monthlySaved, currencySymbol)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">
                      Runway gained
                    </div>
                    <div className="text-[16px] font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                      +{habitAnalysis.cutSimulation.extraRunwayDays}d
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">extra buffer</div>
                  </div>
                </div>

                {/* Actionable Trade-Off Levers */}
                <div className="divide-y divide-[var(--border-default)]">
                  {habitAnalysis.levers.map((lever) => (
                    <div key={lever.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5">
                      <TrendDown size={14} strokeWidth={1.5} className="text-[var(--status-success-fg)] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                          {lever.title}
                        </div>
                        <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed mt-0.5">
                          {lever.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 1-Click Action: Turn Decision Into a Real Monthly Budget Cap */}
                {updateData && capRecommendation && (
                  <div className="pt-3 border-t border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] text-[var(--text-secondary)]">
                      {appliedCapNotice ? (
                        <span className="text-[var(--status-success-fg)] font-medium">{appliedCapNotice}</span>
                      ) : (
                        <>Turn this -{cutPercent}% target into a live budget guardrail:</>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyRecommendedCap}
                      className="btn btn--secondary h-[28px] px-3 text-[11.5px] font-medium shrink-0"
                    >
                      Set {capRecommendation.category} cap ({formatMoney(capRecommendation.targetMonthlyCap, currencySymbol)}/mo)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <NoDataWave height={150} />
            )}
          </LayerCard.Primary>
        </LayerCard>
      </div>

      {/* ========================================================================= */}
      {/* LOWER DETAILED DECK: Category Allocation & Transaction Activity           */}
      {/* ========================================================================= */}
      <div className="pt-2 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-start">
        
        {/* Category Breakdown (7 cols) */}
        <LayerCard className="lg:col-span-7">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Category distribution</span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {data.categories.length} categories
            </span>
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4">
            {filteredTransactions.filter(t => t.type === TransactionType.EXPENSE).length > 0 ? (
              <div className="space-y-3">
                {data.categories.map(cat => {
                  const amount = filteredTransactions
                    .filter(t => t.category === cat.name && t.type === TransactionType.EXPENSE)
                    .reduce((sum, t) => sum + t.amount, 0);
                  if (amount <= 0) return null;
                  const percent = metrics.totalExpense > 0 ? (amount / metrics.totalExpense) * 100 : 0;
                  return (
                    <div key={cat.id || cat.name} className="space-y-1.5">
                      <div className="flex justify-between items-center text-[12px]">
                        <span className="font-medium text-[var(--text-primary)] truncate">{cat.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[var(--text-secondary)]">{formatMoney(amount, currencySymbol)}</span>
                          <span className="text-[11px] font-mono text-[var(--text-muted)] w-8 text-right">{Math.round(percent)}%</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div 
                          className="h-full rounded-full transition-all duration-700 bg-[var(--accent-solid)]"
                          style={{ width: `${Math.min(100, percent)}%`, backgroundColor: cat.color || 'var(--accent-solid)' }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <NoDataWave height={100} />
            )}
          </LayerCard.Primary>
        </LayerCard>

        {/* Ledger Activity (5 cols) */}
        <LayerCard className="lg:col-span-5">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span>Recent transactions</span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {filteredTransactions.length} total
            </span>
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4">
            {filteredTransactions.length > 0 ? (
              <div className="divide-y divide-[var(--border-default)] max-h-[220px] overflow-y-auto no-scrollbar">
                {filteredTransactions.slice(0, 5).map(tx => (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between text-[12.5px]">
                    <div className="min-w-0 pr-2">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {tx.note || tx.category || 'Transaction'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono">
                        {tx.date.split('T')[0]} • {tx.category}
                      </div>
                    </div>
                    <span className={`font-mono font-medium shrink-0 ${
                      tx.type === TransactionType.INCOME ? 'text-emerald-400' : 'text-[var(--text-primary)]'
                    }`}>
                      {tx.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(tx.amount, currencySymbol)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <NoDataWave height={100} />
            )}
          </LayerCard.Primary>
        </LayerCard>

      </div>

      {/* ========================================================================= */}
      {/* PHASE 1: EVENTS & OCCASIONS SUMMARY                                       */}
      {/* ========================================================================= */}
      {(data.events || []).length > 0 && (
        <div className="pt-2">
          <LayerCard>
            <LayerCard.Secondary className="flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Flag size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                Events &amp; occasions
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {(data.events || []).length} {(data.events || []).length === 1 ? 'event' : 'events'}
              </span>
            </LayerCard.Secondary>
            <LayerCard.Primary className="p-4">
              <div className="divide-y divide-[var(--border-default)]">
                {(data.events || []).map(ev => {
                  const summary = PredictiveEngine.getEventSummary(data, ev.id);
                  return (
                    <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {ev.isActive && (
                              <span className="w-2 h-2 rounded-full bg-[var(--status-success-fg)] shrink-0" />
                            )}
                            <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                              {ev.name}
                            </span>
                            {ev.excludeFromBaseline && (
                              <span className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
                                <ShieldCheck size={12} strokeWidth={1.5} />
                                Baseline isolated
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] font-mono text-[var(--text-muted)] mt-0.5">
                            {ev.startDate}{ev.endDate ? ` → ${ev.endDate}` : ' → Ongoing'} · {summary.transactionCount} expenses · {formatMoney(summary.dailyAverage, currencySymbol)}/day
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-left sm:text-right">
                            <div className="text-[14px] font-mono font-medium text-[var(--text-primary)]">
                              {formatMoney(summary.totalSpent, currencySymbol)}
                              {summary.budget > 0 && (
                                <span className="text-[12px] text-[var(--text-muted)] font-normal">
                                  {' '}/ {formatMoney(summary.budget, currencySymbol)}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              Haptics.light();
                              setEventScope(eventScope === ev.id ? 'ALL' : ev.id);
                            }}
                            className={`btn btn--xs ${eventScope === ev.id ? 'btn--primary' : 'btn--outline'}`}
                          >
                            {eventScope === ev.id ? 'Viewing' : 'Analyze'}
                          </button>
                        </div>
                      </div>

                      {summary.budget > 0 && (
                        <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              summary.isOverBudget ? 'bg-[var(--status-error-fg)]' : 'bg-[var(--text-primary)]'
                            }`}
                            style={{ width: `${Math.min(100, summary.budgetProgress)}%` }}
                          />
                        </div>
                      )}

                      {summary.categoryBreakdown.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {summary.categoryBreakdown.slice(0, 4).map(c => (
                            <span
                              key={c.category}
                              className="text-[11.5px] text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[6px] px-2 py-0.5 font-mono"
                            >
                              {c.category}: {formatMoney(c.amount, currencySymbol)} ({Math.round(c.percent)}%)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </LayerCard.Primary>
          </LayerCard>
        </div>
      )}

      {/* Phase 4: Category Pacing, Time Trigger Heatmap, MoM Event Frequency vs Intensity, 3-Month Rolling Baseline */}
      <Phase4InsightsSection
        data={data}
        includeOutliers={includeOutliers}
        filteredTransactions={filteredTransactions}
        formatMoney={formatMoney}
        currencySymbol={currencySymbol}
      />

      {/* What-If Scenario Simulator Modal */}
      <SimulationModule isOpen={isSimOpen} onClose={() => setIsSimOpen(false)} data={data} />
    </div>
  );
};
