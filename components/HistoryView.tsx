import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  MagnifyingGlass as Search,
  X,
  FileText,
  Calendar as CalendarIcon,
  ChartPie as PieChart,
  Shuffle,
  Trash as Trash2,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  Receipt,
  Plus,
  DotsThree,
  Check,
  PencilSimple,
  Copy,
  Flag,
  Tag as TagIcon,
  ArrowCounterClockwise
} from '@phosphor-icons/react';
import { Transaction, TransactionType, AppData, BudgetEvent } from '../types';
import { LedgerEngine } from '../services/LedgerEngine';
import { EventModal } from './events/EventModal';
import { CategoryIcon } from './shared/CategoryIcon';
import { CalendarView } from './history/CalendarView';
import { SankeyChart } from './history/SankeyChart';
import { HistoryStats } from './history/HistoryStats';
import { Haptics } from '../services/haptics';
import { Pagination, GlassCheckbox } from './shared/CommonUI';
import { Table, ScrollableTable } from './shared/Table';
import { LayerCard } from './shared/LayerCard';
import { TablePaginationFooter } from './shared/TablePaginationFooter';
import { EmptyStateSeeder } from './shared/EmptyStateSeeder';
import { CustomSelect } from './shared/CustomSelect';
import { HorizontalScrollArea } from './shared/HorizontalScrollArea';
import { Modal } from './shared/Modal';
import Papa from 'papaparse';
import { saveAs } from 'file-saver';

interface HistoryProps {
  data: AppData;
  updateData?: (d: Partial<AppData>) => void;
  onRequestDelete: (id: string) => void;
  formatMoney: (val: number, sym: string) => string;
  onEditTransaction: (t: Transaction) => void;
  isDesktop?: boolean;
}

type SortKey = 'date' | 'amount' | 'category' | 'type';
type SortDirection = 'asc' | 'desc';

export const HistoryView: React.FC<HistoryProps> = ({ 
  data, 
  updateData, 
  onRequestDelete, 
  formatMoney, 
  onEditTransaction,
  isDesktop: propIsDesktop
}) => {
  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'stats' | 'flow'>('list');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'EXPENSE' | 'INCOME'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [eventFilter, setEventFilter] = useState<string>('ALL');
  const [tagFilter, setTagFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const ITEMS_PER_PAGE = 12;
  const [currentPage, setCurrentPage] = useState(1);
  const [isMobile, setIsMobile] = useState(!propIsDesktop && typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeRowMenu, setActiveRowMenu] = useState<{
    id: string;
    top: number;
    right: number;
    openUpwards: boolean;
  } | null>(null);
  const [isGroupMenuOpen, setIsGroupMenuOpen] = useState(false);
  const [isBulkTagMenuOpen, setIsBulkTagMenuOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [isNewEventModalOpen, setIsNewEventModalOpen] = useState(false);
  const [isTrashOpen, setIsTrashOpen] = useState(false);

  const deletedItems = data.deletedTransactions || [];

  const handleRestoreFromTrash = (txId: string) => {
    if (!updateData) return;
    const found = deletedItems.find(d => d.id === txId);
    if (!found) return;
    const { deletedAt: _ignored, ...restored } = found;
    Haptics.success();
    updateData({
      transactions: [restored, ...(data.transactions || [])],
      deletedTransactions: deletedItems.filter(d => d.id !== txId)
    });
  };

  const handleEmptyTrash = () => {
    if (!updateData) return;
    Haptics.light();
    updateData({ deletedTransactions: [] });
    setIsTrashOpen(false);
  };

  const eventsMap = useMemo(() => {
    const map = new Map<string, BudgetEvent>();
    (data.events || []).forEach(ev => map.set(ev.id, ev));
    return map;
  }, [data.events]);

  const handleAssignSelectedToEvent = (targetEventId: string | undefined) => {
    if (!updateData || selectedIds.length === 0) return;
    Haptics.light();
    const idSet = new Set(selectedIds);
    const updatedTransactions = (data.transactions || []).map((t, idx) => {
      const txId = t.id ? String(t.id) : `tx_${idx}_${t.date || ''}_${t.amount || 0}`;
      if (idSet.has(txId)) {
        return { ...t, eventId: targetEventId, updated_at: new Date().toISOString() };
      }
      return t;
    });
    updateData({ transactions: updatedTransactions });
    setSelectedIds([]);
    setIsGroupMenuOpen(false);
  };

  const handleBulkAddTag = (rawTag: string) => {
    const clean = rawTag.replace(/^#+/, '').trim().toLowerCase();
    if (!clean || !updateData || selectedIds.length === 0) return;
    Haptics.light();
    const idSet = new Set(selectedIds);
    const now = new Date().toISOString();
    const updatedTransactions = (data.transactions || []).map((t, idx) => {
      const txId = t.id ? String(t.id) : `tx_${idx}_${t.date || ''}_${t.amount || 0}`;
      if (idSet.has(txId)) {
        const existing = (t.tags || []).map(tg => tg.trim().toLowerCase()).filter(Boolean);
        const nextTags = existing.includes(clean) ? existing : [...existing, clean];
        return { ...t, tags: nextTags, updated_at: now };
      }
      return t;
    });
    updateData({ transactions: updatedTransactions });
    setBulkTagInput('');
    setIsBulkTagMenuOpen(false);
    setSelectedIds([]);
  };

  const handleBulkClearTags = () => {
    if (!updateData || selectedIds.length === 0) return;
    Haptics.light();
    const idSet = new Set(selectedIds);
    const now = new Date().toISOString();
    const updatedTransactions = (data.transactions || []).map((t, idx) => {
      const txId = t.id ? String(t.id) : `tx_${idx}_${t.date || ''}_${t.amount || 0}`;
      if (idSet.has(txId)) {
        return { ...t, tags: undefined, updated_at: now };
      }
      return t;
    });
    updateData({ transactions: updatedTransactions });
    setIsBulkTagMenuOpen(false);
    setSelectedIds([]);
  };

  useEffect(() => {
    const handleCloseMenu = () => setActiveRowMenu(null);
    if (activeRowMenu) {
      window.addEventListener('click', handleCloseMenu);
    }
    return () => window.removeEventListener('click', handleCloseMenu);
  }, [activeRowMenu]);

  const handleDuplicateTransaction = (t: Transaction) => {
    Haptics.light();
    if (!updateData) return;
    const newTx: Transaction = {
      ...t,
      id: crypto.randomUUID(),
      date: new Date().toISOString()
    };
    updateData({ transactions: [newTx, ...(data.transactions || [])] });
  };

  const handleRefundTransaction = (t: Transaction) => {
    if (!updateData || t.type !== TransactionType.EXPENSE || t.isRefund) return;
    const refundTx = LedgerEngine.buildRefundTransaction(t, t.amount);
    if (!refundTx) return;
    Haptics.success();
    updateData({ transactions: [refundTx, ...(data.transactions || [])] });
  };

  const handleExportCSV = () => {
    Haptics.light();
    if (!filteredTransactions.length) return;
    const txs = filteredTransactions.map(t => ({
      Date: new Date(t.date).toISOString().split('T')[0],
      Type: t.type,
      Category: t.category,
      Amount: t.amount,
      Note: t.note || '',
      Wallet: data.wallets?.find(w => w.id === t.walletId)?.name || 'Default'
    }));
    const csv = Papa.unparse(txs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `trackxpense_history_${new Date().toISOString().split('T')[0]}.csv`);
  };

  useEffect(() => {
    const handleResize = () => {
      if (propIsDesktop !== undefined) {
        setIsMobile(!propIsDesktop);
      } else {
        setIsMobile(window.innerWidth < 768);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [propIsDesktop]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (dateRange.start) count++;
    if (dateRange.end) count++;
    if (typeFilter !== 'ALL') count++;
    if (searchTerm && searchTerm.startsWith('#')) count++;
    return count;
  }, [dateRange, typeFilter, searchTerm]);

  const walletTransactions = useMemo(() => 
    (data.transactions || []).filter((t: Transaction) => {
      const isWalletMatch = t.walletId === data.currentWalletId;
      if (data.settings.privacyMode && t.isPrivate) return false;
      return isWalletMatch;
    })
  , [data.transactions, data.currentWalletId, data.settings.privacyMode]);
  
  const allTags = useMemo(() => {
    const counts: Record<string, number> = {};
    walletTransactions.forEach(t => {
      const structured = (t.tags || []).map(tg => tg.replace(/^#+/, '').trim().toLowerCase());
      const inline = (t.note?.match(/#([a-zA-Z0-9_-]+)/g) || []).map(tg => tg.slice(1).toLowerCase());
      Array.from(new Set([...structured, ...inline])).forEach(tg => {
        if (tg) counts[tg] = (counts[tg] || 0) + 1;
      });
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([tg]) => tg);
  }, [walletTransactions]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    walletTransactions.forEach(t => {
      if (t.category) set.add(t.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [walletTransactions]);

  const filteredTransactions = useMemo(() => {
    let filtered = walletTransactions.filter(t => {
      const walletName = data.wallets.find(w => w.id === t.walletId)?.name || '';
      const splitContent = t.splits?.map(s => `${s.category} ${s.note || ''} ${s.amount}`).join(' ') || '';
      const txTags = Array.from(
        new Set([
          ...(t.tags || []).map(tg => tg.replace(/^#+/, '').trim().toLowerCase()),
          ...(t.note?.match(/#([a-zA-Z0-9_-]+)/g) || []).map(tg => tg.slice(1).toLowerCase())
        ])
      ).filter(Boolean);
      const tagContent = txTags.map(tg => `#${tg} ${tg}`).join(' ');
      
      const searchContent = `${t.note || ''} ${t.category} ${t.amount} ${walletName} ${splitContent} ${tagContent}`.toLowerCase();
      const matchSearch = searchTerm ? searchContent.includes(searchTerm.toLowerCase()) : true;
      const matchType = typeFilter === 'ALL' || t.type === typeFilter;
      const matchCategory = categoryFilter === 'ALL' || t.category === categoryFilter;
      const matchTag = tagFilter === 'ALL' || txTags.includes(tagFilter);
      const matchEvent = eventFilter === 'ALL'
        ? true
        : eventFilter === 'NONE'
          ? !t.eventId
          : t.eventId === eventFilter;
      
      const matchStart = dateRange.start ? t.date >= dateRange.start : true;
      const matchEnd = dateRange.end ? t.date <= dateRange.end + 'T23:59:59' : true;
      return matchSearch && matchType && matchCategory && matchTag && matchEvent && matchStart && matchEnd;
    });

    filtered.sort((a, b) => {
      let valA: any, valB: any;
      if (sortKey === 'amount') { valA = a.amount; valB = b.amount; }
      else if (sortKey === 'category') { valA = (a.category || '').toLowerCase(); valB = (b.category || '').toLowerCase(); }
      else if (sortKey === 'type') { valA = (a.type || '').toLowerCase(); valB = (b.type || '').toLowerCase(); }
      else { valA = new Date(a.date).getTime(); valB = new Date(b.date).getTime(); }
      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return filtered;
  }, [walletTransactions, searchTerm, typeFilter, categoryFilter, tagFilter, eventFilter, dateRange, sortKey, sortDirection, data.wallets]);

  // Live filtered summary stats for instant habit auditing in the ledger
  const filteredSummary = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === TransactionType.EXPENSE);
    const incomes = filteredTransactions.filter(t => t.type === TransactionType.INCOME);
    const totalSpent = expenses.reduce((s, t) => s + t.amount, 0);
    const totalIncome = incomes.reduce((s, t) => s + t.amount, 0);
    const avgExpense = expenses.length > 0 ? totalSpent / expenses.length : 0;
    return {
      expenseCount: expenses.length,
      totalSpent,
      totalIncome,
      avgExpense
    };
  }, [filteredTransactions]);

  const totalPages = Math.ceil(filteredTransactions.length / ITEMS_PER_PAGE) || 1;
  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredTransactions.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredTransactions, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, typeFilter, categoryFilter, tagFilter, eventFilter, dateRange, sortKey, sortDirection]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const selectAllCurrentPage = () => {
    const pageIds = paginatedTransactions.map(t => t.id);
    const allSelected = pageIds.length > 0 && pageIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !pageIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBatchDelete = () => {
    if (selectedIds.length === 0 || !data || !updateData) return;
    if (confirm(`Move ${selectedIds.length} selected transactions to Trash?`)) {
      const nowIso = new Date().toISOString();
      const removed = data.transactions
        .filter(t => selectedIds.includes(t.id))
        .map(t => ({ ...t, deletedAt: nowIso }));
      updateData({
        transactions: data.transactions.filter(t => !selectedIds.includes(t.id)),
        deletedTransactions: [...removed, ...(data.deletedTransactions || [])].slice(0, 50)
      });
      setSelectedIds([]);
      Haptics.success();
    }
  };

  const exportCSV = () => {
    const targets = selectedIds.length > 0 
      ? filteredTransactions.filter(t => selectedIds.includes(t.id)) 
      : filteredTransactions;
    const headers = ["Date", "Type", "Category", "Amount", "Note", "Tags"];
    const rows = targets.map(t => [
      t.date.split('T')[0],
      t.type,
      t.category,
      t.amount,
      `"${(t.note || '').replace(/"/g, '""')}"`,
      `"${(t.tags || []).map(tg => `#${tg}`).join(' ')}"`
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `trackxpense_transactions_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection(key === 'date' ? 'desc' : 'asc'); }
  };

  return (
    <div className="animate-in fade-in duration-300 w-full mx-auto pb-6 select-none space-y-4">
      
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <h2 className="text-[18px] sm:text-[22px] font-semibold text-[var(--text-primary)]">
            Transactions ledger
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Audit, inspect, and analyze all activity across your unified accounts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedIds.length > 0 && (
            <button
              onClick={handleBatchDelete}
              className="h-[34px] px-3 bg-[var(--status-error-bg)] text-[var(--status-error-fg)] border border-[var(--status-error-fg)]/30 rounded-[6px] text-sm font-medium flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Trash2 size={15} strokeWidth={1.5} />
              <span>Delete ({selectedIds.length})</span>
            </button>
          )}

          {deletedItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                Haptics.light();
                setIsTrashOpen(true);
              }}
              className="h-[34px] px-3 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] rounded-[6px] flex items-center gap-1.5 cursor-pointer"
              title="Recently deleted transactions (Undo bin)"
            >
              <ArrowCounterClockwise size={14} strokeWidth={1.5} />
              <span>Trash ({deletedItems.length})</span>
            </button>
          )}

          <button 
            onClick={exportCSV} 
            className="h-[34px] px-3.5 text-sm font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] rounded-[6px] flex items-center gap-2 cursor-pointer"
          >
            <Download size={15} strokeWidth={1.5} /> 
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Cloudflare Underline Tab Bar (Cleanly wraps into two rows on narrow phones) */}
      <div className="border-b border-[var(--border-default)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 pt-1">
        {/* Left: Type Filter Tabs */}
        <HorizontalScrollArea className="flex items-center gap-6" fadeWidth={28}>
          <button
            onClick={() => { Haptics.light(); setTypeFilter('ALL'); }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              typeFilter === 'ALL'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>All</span>
            <span className="text-[0.9em] font-mono text-[var(--text-muted)]">
              {walletTransactions.length}
            </span>
          </button>
          <button
            onClick={() => { Haptics.light(); setTypeFilter('EXPENSE'); }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              typeFilter === 'EXPENSE'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>Expenses</span>
            <span className="text-[0.9em] font-mono text-[var(--text-muted)]">
              {walletTransactions.filter(t => t.type === TransactionType.EXPENSE).length}
            </span>
          </button>
          <button
            onClick={() => { Haptics.light(); setTypeFilter('INCOME'); }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              typeFilter === 'INCOME'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>Income</span>
            <span className="text-[0.9em] font-mono text-[var(--text-muted)]">
              {walletTransactions.filter(t => t.type === TransactionType.INCOME).length}
            </span>
          </button>
        </HorizontalScrollArea>

        {/* Right: View Mode Underline Tabs */}
        <HorizontalScrollArea className="flex items-center gap-5" fadeWidth={28}>
          {[
            { id: 'list', icon: FileText, label: 'Ledger' },
            { id: 'calendar', icon: CalendarIcon, label: 'Calendar' },
            { id: 'stats', icon: PieChart, label: 'Stats' },
            { id: 'flow', icon: Shuffle, label: 'Sankey' }
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => { Haptics.light(); setViewMode(tab.id as any); }}
                className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon size={14} strokeWidth={1.5} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </HorizontalScrollArea>
      </div>

      {/* Smart Compact Toolbar: Row 1 (Search + Unified Date Range + Sort), Row 2 (Facet Filters: Category, Event, #Tags) */}
      <div className="flex flex-col gap-2 pt-1">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2">
          {/* Search Input */}
          <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-[var(--bg-surface)] rounded-[6px] px-3 h-[36px] border border-[var(--border-default)] focus-within:border-[var(--border-active)] transition-colors">
            <Search size={14} className="text-[var(--text-muted)] shrink-0 stroke-[1.5px]" />
            <input 
              type="text" 
              placeholder="Search note, category, or merchant..." 
              value={searchTerm} 
              onChange={e => setSearchTerm(e.target.value)} 
              className="bg-transparent text-[13px] text-[var(--text-primary)] w-full outline-none placeholder:text-[var(--text-muted)]" 
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">
                <X size={13} strokeWidth={1.5} />
              </button>
            )}
          </div>

          {/* Unified Compact Date Range Pill + Sort */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-default)] focus-within:border-[var(--border-active)] rounded-[6px] h-[36px] px-2.5 transition-colors">
              <CalendarIcon size={13} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
              <input 
                type="date" 
                value={dateRange.start} 
                onChange={e => setDateRange(prev => ({...prev, start: e.target.value}))}
                className="bg-transparent text-[12px] font-mono text-[var(--text-primary)] outline-none w-[112px] cursor-pointer"
                title="Start Date"
              />
              <span className="text-[var(--text-muted)] text-[11px]">–</span>
              <input 
                type="date" 
                value={dateRange.end} 
                onChange={e => setDateRange(prev => ({...prev, end: e.target.value}))}
                className="bg-transparent text-[12px] font-mono text-[var(--text-primary)] outline-none w-[112px] cursor-pointer"
                title="End Date"
              />
            </div>

            <CustomSelect
              value={`${sortKey}:${sortDirection}`}
              onChange={(val) => {
                const [k, d] = val.split(':') as [SortKey, SortDirection];
                setSortKey(k);
                setSortDirection(d);
              }}
              options={[
                { value: 'date:desc', label: 'Newest first' },
                { value: 'date:asc', label: 'Oldest first' },
                { value: 'amount:desc', label: 'Highest amount' },
                { value: 'amount:asc', label: 'Lowest amount' },
                { value: 'category:asc', label: 'Category A–Z' },
                { value: 'category:desc', label: 'Category Z–A' },
                { value: 'type:asc', label: 'Type A–Z' },
                { value: 'type:desc', label: 'Type Z–A' }
              ]}
              placeholder="Sort by"
              size="md"
              searchable={false}
              className="w-full sm:w-[152px]"
            />
          </div>
        </div>

        {/* Row 2: Facet Filters (Category, Event, #Tags, Reset) */}
        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'ALL', label: 'All categories' },
              ...availableCategories.map(cat => ({ value: cat, label: cat }))
            ]}
            placeholder="All categories"
            size="sm"
            className="w-[155px]"
          />

          {(data.events || []).length > 0 && (
            <CustomSelect
              value={eventFilter}
              onChange={setEventFilter}
              options={[
                { value: 'ALL', label: 'All events' },
                { value: 'NONE', label: 'No event (baseline)' },
                ...(data.events || []).map(ev => ({ value: ev.id, label: ev.name }))
              ]}
              placeholder="All events"
              size="sm"
              className="w-[155px]"
            />
          )}

          {allTags.length > 0 && (
            <CustomSelect
              value={tagFilter}
              onChange={setTagFilter}
              searchable={false}
              options={[
                { value: 'ALL', label: 'All #tags' },
                ...allTags.map(tg => ({ value: tg, label: `#${tg}` }))
              ]}
              placeholder="All #tags"
              size="sm"
              className="w-[135px]"
            />
          )}

          {(dateRange.start || dateRange.end || categoryFilter !== 'ALL' || eventFilter !== 'ALL' || tagFilter !== 'ALL' || searchTerm || typeFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setDateRange({start: '', end: ''});
                setCategoryFilter('ALL');
                setEventFilter('ALL');
                setTagFilter('ALL');
                setSearchTerm('');
                setTypeFilter('ALL');
              }}
              className="btn btn--ghost btn--xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Main View Mode Panes */}
      {viewMode === 'calendar' && (
        <CalendarView 
          transactions={filteredTransactions} 
          onSelectDate={(d) => setDateRange({ start: d, end: d })}
          currencySymbol={data.settings.currencySymbol}
          formatMoney={formatMoney}
        />
      )}

      {viewMode === 'stats' && (
        <HistoryStats 
          transactions={filteredTransactions} 
          data={data} 
          formatMoney={formatMoney} 
        />
      )}

      {viewMode === 'flow' && (
        <SankeyChart 
          transactions={filteredTransactions} 
          categories={data?.categories || []} 
        />
      )}

      {viewMode === 'list' && (
        <div className="space-y-3">
          {filteredTransactions.length === 0 ? (
            <EmptyStateSeeder data={data} updateData={updateData} />
          ) : (
            <LayerCard>
              {/* Outer LayerCard.Secondary Header (Cloudflare / Lumen layout + Filtered Habit Summary) */}
              <LayerCard.Secondary className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    All records
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono">
                    {filteredTransactions.length} {filteredTransactions.length === 1 ? 'record' : 'records'}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11.5px] font-mono text-[var(--text-secondary)]">
                  {filteredSummary.totalSpent > 0 && (
                    <span>
                      Spent <strong className="text-[var(--text-primary)] font-medium">{formatMoney(filteredSummary.totalSpent, data.settings.currencySymbol)}</strong>
                    </span>
                  )}
                  {filteredSummary.expenseCount > 0 && (
                    <span>
                      Avg <strong className="text-[var(--text-primary)] font-medium">{formatMoney(filteredSummary.avgExpense, data.settings.currencySymbol)}</strong>
                    </span>
                  )}
                  {filteredSummary.totalIncome > 0 && (
                    <span>
                      In <strong className="text-[var(--status-success-fg)] font-medium">+{formatMoney(filteredSummary.totalIncome, data.settings.currencySymbol)}</strong>
                    </span>
                  )}
                </div>
              </LayerCard.Secondary>

              <LayerCard.Primary className="p-0 overflow-hidden">
              {/* Cloudflare Bulk Selection Bar: only visible when entries are selected */}
              {selectedIds.length > 0 && (
                <div className="px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-default)] flex items-center justify-between text-[12px] animate-in fade-in duration-150">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-[var(--text-primary)] font-mono">
                      {selectedIds.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      Cancel selection
                    </button>
                  </div>
                  <div className="flex items-center gap-2 relative">
                    {updateData && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setIsBulkTagMenuOpen(!isBulkTagMenuOpen);
                            setIsGroupMenuOpen(false);
                          }}
                          className="h-[26px] px-2.5 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] font-medium text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <TagIcon size={12} strokeWidth={1.5} />
                          <span>Add #tag</span>
                        </button>
                        {isBulkTagMenuOpen && (
                          <div className="absolute right-0 mt-1.5 w-56 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[8px] p-2 z-50 shadow-lg space-y-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={bulkTagInput}
                                onChange={(e) => setBulkTagInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleBulkAddTag(bulkTagInput);
                                  }
                                }}
                                placeholder="e.g. date, commute..."
                                className="flex-1 min-w-0 h-[28px] px-2 rounded-[5px] bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[12px] text-[var(--text-primary)] outline-none"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => handleBulkAddTag(bulkTagInput)}
                                disabled={!bulkTagInput.trim()}
                                className="btn btn--primary h-[28px] px-2.5 text-[11px] shrink-0"
                              >
                                Add
                              </button>
                            </div>
                            {allTags.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1 border-t border-[var(--border-default)]">
                                {allTags.slice(0, 8).map(tg => (
                                  <button
                                    key={tg}
                                    type="button"
                                    onClick={() => handleBulkAddTag(tg)}
                                    className="px-2 py-0.5 rounded-[4px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                  >
                                    #{tg}
                                  </button>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={handleBulkClearTags}
                              className="w-full text-left px-2 py-1 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] border-t border-[var(--border-default)] pt-1.5 cursor-pointer"
                            >
                              Clear tags from selected
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {updateData && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setIsGroupMenuOpen(!isGroupMenuOpen);
                            setIsBulkTagMenuOpen(false);
                          }}
                          className="h-[26px] px-2.5 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] rounded-[4px] font-medium text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Flag size={12} strokeWidth={1.5} />
                          <span>Group into event</span>
                        </button>
                        {isGroupMenuOpen && (
                          <div className="absolute right-0 mt-1.5 w-52 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[8px] py-1 z-50 shadow-lg">
                            {(data.events || []).map(ev => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => handleAssignSelectedToEvent(ev.id)}
                                className="w-full text-left px-3 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-between cursor-pointer"
                              >
                                <span className="truncate">{ev.name}</span>
                                {ev.isActive && <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success-fg)] shrink-0" />}
                              </button>
                            ))}
                            {(data.events || []).length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleAssignSelectedToEvent(undefined)}
                                className="w-full text-left px-3 py-1.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] border-t border-[var(--border-default)] cursor-pointer"
                              >
                                Remove from event
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setIsGroupMenuOpen(false);
                                setIsNewEventModalOpen(true);
                              }}
                              className="w-full text-left px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border-t border-[var(--border-default)] flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus size={12} strokeWidth={1.5} />
                              <span>New event...</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleBatchDelete}
                      className="h-[26px] px-2.5 bg-[var(--status-error-bg)] text-[var(--status-error-fg)] hover:opacity-90 rounded-[4px] font-medium text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 size={12} strokeWidth={1.5} />
                      <span>Delete ({selectedIds.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Horizontally Scrollable Table with Pinned Columns (Consistent across Phone, Tablet & Desktop) */}
              <div className="w-full">
                <ScrollableTable hasPinnedColumns>
                <Table className="w-full min-w-[540px] text-left border-collapse">
                  <Table.Header>
                    <Table.Row className="border-b border-[var(--color-kumo-hairline)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-secondary)]">
                      {selectedIds.length > 0 && (
                        <Table.Head className="px-3 py-2.5 w-9 table-pin-left">
                          <GlassCheckbox 
                            checked={paginatedTransactions.length > 0 && paginatedTransactions.every((t, idx) => selectedIds.includes(t.id ? String(t.id) : `tx_${idx}_${t.date}`))}
                            onChange={selectAllCurrentPage}
                          />
                        </Table.Head>
                      )}
                      <Table.Head
                        className={`px-2.5 py-2.5 w-8 cursor-pointer hover:text-[var(--text-primary)] select-none ${selectedIds.length === 0 ? 'table-pin-left' : ''}`}
                        onClick={() => toggleSort('type')}
                        title="Sort by type"
                      >
                        <div className="flex items-center justify-center">
                          {sortKey === 'type' ? (sortDirection === 'asc' ? <ArrowUp size={11}/> : <ArrowDown size={11}/>) : null}
                        </div>
                      </Table.Head>
                      <Table.Head 
                        className="px-3 py-2.5 cursor-pointer hover:text-[var(--text-primary)] select-none"
                        onClick={() => toggleSort('date')}
                      >
                        <div className="flex items-center gap-1">
                          Date {sortKey === 'date' && (sortDirection === 'asc' ? <ArrowUp size={11}/> : <ArrowDown size={11}/>)}
                        </div>
                      </Table.Head>
                      <Table.Head 
                        className="px-3 py-2.5 cursor-pointer hover:text-[var(--text-primary)] select-none"
                        onClick={() => toggleSort('category')}
                      >
                        <div className="flex items-center gap-1">
                          Category {sortKey === 'category' && (sortDirection === 'asc' ? <ArrowUp size={11}/> : <ArrowDown size={11}/>)}
                        </div>
                      </Table.Head>
                      <Table.Head className="px-3 py-2.5">
                        Note
                      </Table.Head>
                      <Table.Head 
                        className="px-3 py-2.5 text-right cursor-pointer hover:text-[var(--text-primary)] select-none table-pin-right-offset table-pin-right-edge"
                        onClick={() => toggleSort('amount')}
                      >
                        <div className="flex items-center justify-end gap-1">
                          Amount {sortKey === 'amount' && (sortDirection === 'asc' ? <ArrowUp size={11}/> : <ArrowDown size={11}/>)}
                        </div>
                      </Table.Head>
                      <Table.Head className="px-2 py-2.5 w-10 text-right table-pin-right"></Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body className="divide-y divide-[var(--color-kumo-hairline)]">
                    {paginatedTransactions.map((t, idx) => {
                      const txId = t.id ? String(t.id) : `tx_${idx}_${t.date || ''}_${t.amount || 0}`;
                      const isSelected = selectedIds.includes(txId);
                      const isMenuOpen = activeRowMenu?.id === txId;

                      return (
                        <Table.Row 
                          key={txId}
                          data-selected={isSelected ? 'true' : undefined}
                          variant={isSelected ? 'selected' : 'default'}
                          onClick={() => onEditTransaction(t)} 
                          className={`hover:bg-[var(--bg-surface-hover)] cursor-pointer ${
                            isSelected ? 'bg-[var(--bg-subtle)]' : ''
                          }`}
                        >
                          {selectedIds.length > 0 && (
                            <Table.Cell className="px-3 py-2.5 table-pin-left" onClick={e => e.stopPropagation()}>
                              <GlassCheckbox 
                                checked={isSelected}
                                onChange={() => toggleSelect(txId)}
                              />
                            </Table.Cell>
                          )}
                          <Table.Cell
                            className={`px-2.5 py-2.5 w-8 whitespace-nowrap ${selectedIds.length === 0 ? 'table-pin-left' : ''}`}
                            title={t.type === TransactionType.INCOME ? 'Income' : t.type === TransactionType.TRANSFER ? 'Transfer' : 'Expense'}
                          >
                            <div className="flex items-center justify-center">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  t.type === TransactionType.INCOME
                                    ? 'bg-[var(--text-primary)]'
                                    : t.type === TransactionType.TRANSFER
                                      ? 'bg-[var(--text-muted)]'
                                      : 'bg-[var(--status-error-fg)]'
                                }`}
                              />
                            </div>
                          </Table.Cell>
                          <Table.Cell className="px-3 py-2 whitespace-nowrap">
                            <div className="flex flex-col leading-tight">
                              <span className="text-[12.5px] font-medium text-[var(--text-primary)] font-mono">
                                {new Date(t.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' })}
                              </span>
                              <span className="text-[10.5px] text-[var(--text-muted)] font-mono mt-0.5">
                                {new Date(t.date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                          </Table.Cell>
                          <Table.Cell className="px-3 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <CategoryIcon category={t.category} color={data.categories?.find(c => c.name === t.category)?.color} />
                              <span className="text-[13.5px] font-medium text-[var(--text-primary)]">{t.category}</span>
                            </div>
                          </Table.Cell>
                          <Table.Cell className="px-3 py-2.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[14px] text-[var(--text-primary)] line-clamp-1 max-w-[280px]">
                                {t.note || <span className="text-[var(--text-muted)] italic">No note</span>}
                              </span>
                              {t.eventId && eventsMap.get(t.eventId) && (
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEventFilter(t.eventId!);
                                  }}
                                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]"
                                  title={`Filter by ${eventsMap.get(t.eventId)?.name}`}
                                >
                                  <Flag size={10} strokeWidth={1.5} />
                                  <span className="max-w-[110px] truncate">{eventsMap.get(t.eventId)?.name}</span>
                                </span>
                              )}
                              {(t.tags || []).slice(0, 3).map(tg => {
                                const clean = tg.replace(/^#+/, '').trim().toLowerCase();
                                if (!clean) return null;
                                return (
                                  <span
                                    key={clean}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setTagFilter(tagFilter === clean ? 'ALL' : clean);
                                    }}
                                    className={`shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-mono border transition-colors ${
                                      tagFilter === clean
                                        ? 'bg-[var(--accent-solid)] text-[var(--accent-text)] border-[var(--accent-solid)] font-medium'
                                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-default)] hover:text-[var(--text-primary)]'
                                    }`}
                                    title={`Filter by #${clean}`}
                                  >
                                    #{clean}
                                  </span>
                                );
                              })}
                            </div>
                          </Table.Cell>
                          <Table.Cell className="px-4 py-2.5 text-right whitespace-nowrap table-pin-right-offset table-pin-right-edge">
                            <span className={`text-[14px] font-medium font-mono ${
                              t.type === TransactionType.INCOME ? 'text-[var(--status-success-fg)]' : 'text-[var(--text-primary)]'
                            }`}>
                              {t.type === TransactionType.INCOME ? '+' : '-'}{formatMoney(t.amount, data.settings.currencySymbol)}
                            </span>
                          </Table.Cell>
                          <Table.Cell className="px-3 py-2.5 w-10 text-right whitespace-nowrap relative table-pin-right" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isMenuOpen) {
                                  setActiveRowMenu(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const openUp = window.innerHeight - rect.bottom < 210;
                                setActiveRowMenu({
                                  id: txId,
                                  top: openUp ? rect.top - 6 : rect.bottom + 6,
                                  right: Math.max(8, window.innerWidth - rect.right),
                                  openUpwards: openUp
                                });
                              }}
                              className="w-6 h-6 rounded-[4px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] inline-flex items-center justify-center cursor-pointer"
                              title="Row options"
                            >
                              <DotsThree size={16} weight="regular" />
                            </button>
                            {isMenuOpen && activeRowMenu && typeof document !== 'undefined' && createPortal(
                              <>
                                <div
                                  className="fixed inset-0 z-[9998]"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveRowMenu(null);
                                  }}
                                />
                                <div
                                  style={{
                                    position: 'fixed',
                                    top: activeRowMenu.top,
                                    right: activeRowMenu.right,
                                    transform: activeRowMenu.openUpwards ? 'translateY(-100%)' : undefined
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="z-[9999] w-36 bg-[var(--bg-surface)] border border-[var(--border-default)] ring-1 ring-[var(--border-strong)] rounded-[6px] shadow-[0_8px_24px_rgba(0,0,0,0.55)] p-1 text-[13px] animate-in fade-in zoom-in-95 duration-100 text-left select-none"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      toggleSelect(txId);
                                      setActiveRowMenu(null);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer text-[12.5px]"
                                  >
                                    <Check size={13} strokeWidth={1.5} />
                                    <span>{isSelected ? 'Deselect' : 'Select'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onEditTransaction(t);
                                      setActiveRowMenu(null);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer text-[12.5px]"
                                  >
                                    <PencilSimple size={13} strokeWidth={1.5} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleDuplicateTransaction(t);
                                      setActiveRowMenu(null);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer text-[12.5px]"
                                  >
                                    <Copy size={13} strokeWidth={1.5} />
                                    <span>Duplicate</span>
                                  </button>
                                  {t.type === TransactionType.EXPENSE && !t.isRefund && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleRefundTransaction(t);
                                        setActiveRowMenu(null);
                                      }}
                                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-[var(--status-success-fg)] hover:bg-[var(--bg-surface-hover)] cursor-pointer text-[12.5px]"
                                    >
                                      <ArrowCounterClockwise size={13} strokeWidth={1.5} />
                                      <span>Log refund</span>
                                    </button>
                                  )}
                                  <div className="my-1 border-t border-[var(--border-default)]" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onRequestDelete(txId);
                                      setActiveRowMenu(null);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)] cursor-pointer text-[12.5px]"
                                  >
                                    <Trash2 size={13} strokeWidth={1.5} />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </>,
                              document.body
                            )}
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table>
                </ScrollableTable>
              </div>

              {/* Kumo Table Pagination Footer */}
              <TablePaginationFooter
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={filteredTransactions.length}
                pageSize={ITEMS_PER_PAGE}
                onPageChange={setCurrentPage}
              />

              </LayerCard.Primary>
            </LayerCard>
          )}
        </div>
      )}

      <Modal isOpen={isTrashOpen} onClose={() => setIsTrashOpen(false)} title={`Undo bin (${deletedItems.length})`}>
        <div className="space-y-3">
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Deleted transactions are safely kept here so accidental taps never break historical totals.
          </p>
          {deletedItems.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-[var(--text-muted)]">Trash is empty.</div>
          ) : (
            <div className="max-h-[340px] overflow-y-auto space-y-2 pr-1">
              {deletedItems.map(item => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-page)]"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {item.note || item.category}
                    </div>
                    <div className="text-[11.5px] font-mono text-[var(--text-muted)]">
                      {item.category} · {formatMoney(item.amount, data.settings.currencySymbol)} · {item.date.split('T')[0]}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestoreFromTrash(item.id)}
                    className="btn btn--outline h-[28px] px-2.5 text-[11.5px] shrink-0"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-between items-center pt-2">
            {deletedItems.length > 0 ? (
              <button type="button" onClick={handleEmptyTrash} className="btn btn--ghost h-[30px] px-2.5 text-[12px] text-[var(--status-error-fg)]">
                Empty trash
              </button>
            ) : (
              <div />
            )}
            <button type="button" onClick={() => setIsTrashOpen(false)} className="btn btn--outline h-[30px] px-3.5 text-[12px]">
              Close
            </button>
          </div>
        </div>
      </Modal>

      {updateData && (
        <EventModal
          isOpen={isNewEventModalOpen}
          onClose={() => setIsNewEventModalOpen(false)}
          data={data}
          updateData={updateData}
          currencySymbol={data.settings.currencySymbol || '$'}
          onCreated={(newEv) => {
            if (selectedIds.length > 0) {
              const idSet = new Set(selectedIds);
              const updatedTransactions = (data.transactions || []).map((t, idx) => {
                const txId = t.id ? String(t.id) : `tx_${idx}_${t.date || ''}_${t.amount || 0}`;
                if (idSet.has(txId)) {
                  return { ...t, eventId: newEv.id, updated_at: new Date().toISOString() };
                }
                return t;
              });
              updateData({
                events: [newEv, ...(newEv.isActive ? (data.events || []).map(e => ({ ...e, isActive: false })) : (data.events || []))],
                transactions: updatedTransactions
              });
              setSelectedIds([]);
            }
          }}
        />
      )}

    </div>
  );
};
