import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Flag,
  Plus,
  MagnifyingGlass as Search,
  CaretRight,
  CalendarBlank,
  ShieldCheck,
  PencilSimple,
  LinkBreak,
  Check,
  X,
  PlayCircle,
  StopCircle,
  Wallet as WalletIcon,
  Tag
} from '@phosphor-icons/react';
import {
  AppData,
  BudgetEvent,
  EVENT_CATEGORIES,
  Transaction,
  TransactionType
} from '../../types';
import { PredictiveEngine } from '../../services/PredictiveEngine';
import { Haptics } from '../../services/haptics';
import { LayerCard } from '../shared/LayerCard';
import { Table, ScrollableTable } from '../shared/Table';
import { CategoryIcon } from '../shared/CategoryIcon';
import {
  Button,
  GlassInput,
  GlassSelect,
  ToggleSwitch,
  GlassCheckbox
} from '../shared/CommonUI';
import { EventModal } from './EventModal';

interface EventsViewProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
  onAddTransactionRequest: (type: TransactionType, quickData?: any) => void;
  onEditTransaction: (tx: Transaction) => void;
  initialEventId?: string | null;
  onClearInitialEvent?: () => void;
}

type StatusTab = 'ALL' | 'ACTIVE' | 'COMPLETED';
type SortOption = 'date:desc' | 'spend:desc' | 'count:desc' | 'name:asc';

export const EventsView: React.FC<EventsViewProps> = ({
  data,
  updateData,
  formatMoney,
  onAddTransactionRequest,
  onEditTransaction,
  initialEventId,
  onClearInitialEvent
}) => {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(initialEventId || null);
  const [statusTab, setStatusTab] = useState<StatusTab>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date:desc');

  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<BudgetEvent | null>(null);

  // Assign existing untagged expenses modal state
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);

  useEffect(() => {
    if (initialEventId) {
      setSelectedEventId(initialEventId);
      if (onClearInitialEvent) onClearInitialEvent();
    }
  }, [initialEventId, onClearInitialEvent]);

  const currentWallet = (data.wallets || []).find(w => w.id === data.currentWalletId);
  const currencySymbol = currentWallet?.currency || data.settings.currencySymbol || '৳';
  const events = data.events || [];

  // Precompute summaries for every event
  const eventRows = useMemo(() => {
    return events.map(ev => ({
      event: ev,
      summary: PredictiveEngine.getEventSummary(data, ev.id)
    }));
  }, [events, data]);

  // Global KPI stats across all events
  const kpiStats = useMemo(() => {
    const totalSpend = eventRows.reduce((s, r) => s + r.summary.totalSpent, 0);
    const totalLogs = eventRows.reduce((s, r) => s + r.summary.transactionCount, 0);
    const activeRow = eventRows.find(r => r.event.isActive) || null;

    const byEventCategory: Record<string, number> = {};
    eventRows.forEach(r => {
      const cat = r.event.category || 'Other';
      byEventCategory[cat] = (byEventCategory[cat] || 0) + r.summary.totalSpent;
    });
    const sortedCats = Object.entries(byEventCategory).sort((a, b) => b[1] - a[1]);
    const topCategory = sortedCats[0]
      ? {
          name: sortedCats[0][0],
          amount: sortedCats[0][1],
          percent: totalSpend > 0 ? Math.round((sortedCats[0][1] / totalSpend) * 100) : 0
        }
      : null;

    return { totalSpend, totalLogs, activeRow, topCategory, categoryTotals: sortedCats };
  }, [eventRows]);

  // Cross-Event Type Rollup (aggregates all events sharing an occasion type, e.g. all "Date & Outing" events)
  const eventTypeRollups = useMemo(() => {
    const groups: Record<
      string,
      {
        category: string;
        eventCount: number;
        totalSpent: number;
        txCount: number;
        catSpend: Record<string, number>;
      }
    > = {};

    for (const row of eventRows) {
      const evCat = row.event.category || 'Other';
      if (!groups[evCat]) {
        groups[evCat] = {
          category: evCat,
          eventCount: 0,
          totalSpent: 0,
          txCount: 0,
          catSpend: {}
        };
      }
      groups[evCat].eventCount += 1;
      groups[evCat].totalSpent += row.summary.totalSpent;
      groups[evCat].txCount += row.summary.transactionCount;
      for (const cb of row.summary.categoryBreakdown) {
        groups[evCat].catSpend[cb.category] = (groups[evCat].catSpend[cb.category] || 0) + cb.amount;
      }
    }

    return Object.values(groups)
      .map(g => {
        const topCategories = Object.entries(g.catSpend)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([name, amount]) => ({
            name,
            amount,
            percent: g.totalSpent > 0 ? Math.round((amount / g.totalSpent) * 100) : 0
          }));
        return {
          ...g,
          avgPerEvent: g.eventCount > 0 ? g.totalSpent / g.eventCount : 0,
          topCategories
        };
      })
      .sort((a, b) => b.totalSpent - a.totalSpent);
  }, [eventRows]);

  const activeCount = useMemo(() => events.filter(e => e.isActive).length, [events]);
  const completedCount = useMemo(() => events.filter(e => !e.isActive).length, [events]);

  // Filtered & sorted rows for the master table
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = eventRows.filter(({ event }) => {
      if (statusTab === 'ACTIVE' && !event.isActive) return false;
      if (statusTab === 'COMPLETED' && event.isActive) return false;
      if (categoryFilter !== 'ALL' && (event.category || 'Other') !== categoryFilter) return false;
      if (q) {
        const hay = `${event.name} ${event.category || ''} ${event.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'spend:desc':
          return b.summary.totalSpent - a.summary.totalSpent;
        case 'count:desc':
          return b.summary.transactionCount - a.summary.transactionCount;
        case 'name:asc':
          return a.event.name.localeCompare(b.event.name);
        case 'date:desc':
        default:
          return (b.event.startDate || '').localeCompare(a.event.startDate || '');
      }
    });

    return list;
  }, [eventRows, statusTab, categoryFilter, searchQuery, sortBy]);

  // Currently selected event for the in-page detail drill-down
  const selectedRow = useMemo(
    () => (selectedEventId ? eventRows.find(r => r.event.id === selectedEventId) || null : null),
    [selectedEventId, eventRows]
  );

  // If the selected event was deleted, return to overview cleanly
  useEffect(() => {
    if (selectedEventId && !selectedRow) {
      setSelectedEventId(null);
    }
  }, [selectedEventId, selectedRow]);

  const selectedEventTransactions = useMemo(() => {
    if (!selectedRow) return [];
    return (data.transactions || [])
      .filter(t => t.eventId === selectedRow.event.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [data.transactions, selectedRow]);

  const unassignedExpenses = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return (data.transactions || [])
      .filter(t => t.type === TransactionType.EXPENSE && !t.eventId)
      .filter(t => {
        if (!q) return true;
        return `${t.note || ''} ${t.category} ${t.date}`.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 60);
  }, [data.transactions, assignSearch]);

  const handleToggleDayMode = (ev: BudgetEvent, nextActive: boolean) => {
    Haptics.light();
    const today = new Date().toISOString().split('T')[0];
    const now = new Date().toISOString();
    const updated = events.map(item => {
      if (item.id === ev.id) {
        return {
          ...item,
          isActive: nextActive,
          endDate: !nextActive ? item.endDate || today : item.endDate,
          updated_at: now
        };
      }
      return nextActive ? { ...item, isActive: false } : item;
    });
    updateData({ events: updated });
  };

  const handleUnlinkTransaction = (txId: string) => {
    Haptics.light();
    const updated = (data.transactions || []).map(t =>
      t.id === txId ? { ...t, eventId: undefined, updated_at: new Date().toISOString() } : t
    );
    updateData({ transactions: updated });
  };

  const handleConfirmAssignExisting = () => {
    if (!selectedRow || selectedTxIds.length === 0) return;
    Haptics.light();
    const idSet = new Set(selectedTxIds);
    const now = new Date().toISOString();
    const updated = (data.transactions || []).map(t =>
      idSet.has(t.id) ? { ...t, eventId: selectedRow.event.id, updated_at: now } : t
    );
    updateData({ transactions: updated });
    setSelectedTxIds([]);
    setAssignSearch('');
    setIsAssignOpen(false);
  };

  const toggleAssignSelect = (id: string) => {
    setSelectedTxIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const getCategoryColor = (catName: string) =>
    (data.categories || []).find(c => c.name === catName)?.color;

  // =========================================================================
  // VIEW B: IN-PAGE EVENT DETAIL DRILL-DOWN
  // =========================================================================
  if (selectedRow) {
    const { event: ev, summary } = selectedRow;
    const linkedWallet = ev.walletId ? (data.wallets || []).find(w => w.id === ev.walletId) : null;
    const remaining = summary.budget > 0 ? summary.budget - summary.totalSpent : 0;

    return (
      <div className="animate-in fade-in duration-200 w-full mx-auto pb-12 space-y-5 select-none">
        {/* Breadcrumb + Top Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => {
                  Haptics.light();
                  setSelectedEventId(null);
                }}
                className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Events
              </button>
              <CaretRight size={12} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              <span className="text-[var(--text-primary)] font-medium truncate">{ev.name}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-[20px] font-medium text-[var(--text-primary)] truncate">
                {ev.name}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]">
                <Tag size={11} strokeWidth={1.5} />
                {ev.category || 'Other'}
              </span>
              {ev.isActive && (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--status-success-fg)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--status-success-fg)]" />
                  Active Day Mode
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-muted)] font-mono">
              <span className="inline-flex items-center gap-1">
                <CalendarBlank size={13} strokeWidth={1.5} />
                {ev.startDate}
                {ev.endDate ? ` → ${ev.endDate}` : ' → Ongoing'}
              </span>
              {ev.excludeFromBaseline && (
                <span className="inline-flex items-center gap-1 font-sans">
                  <ShieldCheck size={13} strokeWidth={1.5} />
                  Isolated from daily baseline
                </span>
              )}
              {linkedWallet && (
                <span className="inline-flex items-center gap-1 font-sans">
                  <WalletIcon size={13} strokeWidth={1.5} />
                  {linkedWallet.name}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 px-2.5 h-[32px] rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <span className="text-[12px] text-[var(--text-secondary)]">Day Mode</span>
              <ToggleSwitch
                checked={ev.isActive}
                onChange={checked => handleToggleDayMode(ev, checked)}
                ariaLabel="Toggle Day Mode for this event"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<PencilSimple size={14} strokeWidth={1.5} />}
              onClick={() => {
                setEditingEvent(ev);
                setIsEventModalOpen(true);
              }}
            >
              Edit
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Plus size={14} strokeWidth={1.5} />}
              onClick={() =>
                onAddTransactionRequest(TransactionType.EXPENSE, {
                  eventId: ev.id
                })
              }
            >
              Log expense
            </Button>
          </div>
        </div>

        {/* 2-Column Analytical Deck: Category Breakdown (Left) | Budget & Stats (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* Category Breakdown (7 cols) */}
          <LayerCard className="lg:col-span-7">
            <LayerCard.Secondary className="flex items-center justify-between">
              <span>Category breakdown</span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {summary.categoryBreakdown.length}{' '}
                {summary.categoryBreakdown.length === 1 ? 'category' : 'categories'}
              </span>
            </LayerCard.Secondary>
            <LayerCard.Primary className="p-4">
              {summary.categoryBreakdown.length > 0 ? (
                <div className="space-y-3">
                  {summary.categoryBreakdown.map(item => (
                    <div key={item.category} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <CategoryIcon
                            category={item.category}
                            color={getCategoryColor(item.category)}
                            size={15}
                            strokeWidth={1.5}
                          />
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {item.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono text-[12.5px]">
                          <span className="text-[var(--text-primary)]">
                            {formatMoney(item.amount, currencySymbol)}
                          </span>
                          <span className="text-[var(--text-muted)] w-9 text-right">
                            {Math.round(item.percent)}%
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, item.percent)}%`,
                            backgroundColor: getCategoryColor(item.category) || 'var(--text-primary)'
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-6 text-center space-y-2">
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    No expenses logged to this event yet.
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Log a new expense or assign existing transactions below to see the breakdown.
                  </p>
                </div>
              )}
            </LayerCard.Primary>
          </LayerCard>

          {/* Budget & Key Stats (5 cols) */}
          <LayerCard className="lg:col-span-5">
            <LayerCard.Secondary className="flex items-center justify-between">
              <span>Budget &amp; overview</span>
              {summary.budget > 0 && (
                <span
                  className={`text-[11px] font-mono ${
                    summary.isOverBudget ? 'text-[var(--status-error-fg)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {Math.round(summary.budgetProgress)}% used
                </span>
              )}
            </LayerCard.Secondary>
            <LayerCard.Primary className="p-4 space-y-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-[12.5px] text-[var(--text-secondary)]">Total spent</span>
                <span className="text-[22px] font-mono font-semibold text-[var(--text-primary)]">
                  {formatMoney(summary.totalSpent, currencySymbol)}
                </span>
              </div>

              {summary.budget > 0 && (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        summary.isOverBudget
                          ? 'bg-[var(--status-error-fg)]'
                          : 'bg-[var(--text-primary)]'
                      }`}
                      style={{ width: `${Math.min(100, summary.budgetProgress)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[12px] font-mono">
                    <span className="text-[var(--text-muted)]">
                      Budget: {formatMoney(summary.budget, currencySymbol)}
                    </span>
                    <span
                      className={
                        remaining < 0
                          ? 'text-[var(--status-error-fg)]'
                          : 'text-[var(--status-success-fg)]'
                      }
                    >
                      {remaining < 0
                        ? `Over by ${formatMoney(Math.abs(remaining), currencySymbol)}`
                        : `${formatMoney(remaining, currencySymbol)} left`}
                    </span>
                  </div>
                </div>
              )}

              <div className="divide-y divide-[var(--border-default)] border-t border-[var(--border-default)] pt-1">
                <div className="py-2 flex items-center justify-between text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">Expenses logged</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {summary.transactionCount}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">Active days</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {summary.activeDays} {summary.activeDays === 1 ? 'day' : 'days'}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between text-[12.5px]">
                  <span className="text-[var(--text-secondary)]">Daily average</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {formatMoney(summary.dailyAverage, currencySymbol)} / day
                  </span>
                </div>
              </div>
            </LayerCard.Primary>
          </LayerCard>
        </div>

        {/* Dedicated Event Expense Ledger (Cloudflare LayerCard Shell) */}
        <LayerCard>
          <LayerCard.Secondary className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                Event expenses
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {selectedEventTransactions.length}{' '}
                {selectedEventTransactions.length === 1 ? 'record' : 'records'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                leftIcon={<Plus size={12} strokeWidth={1.5} />}
                onClick={() => {
                  setSelectedTxIds([]);
                  setAssignSearch('');
                  setIsAssignOpen(true);
                }}
              >
                Assign existing
              </Button>
            </div>
          </LayerCard.Secondary>

          <LayerCard.Primary className="p-0 overflow-hidden">

          {selectedEventTransactions.length > 0 ? (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block">
                <ScrollableTable hasPinnedColumns>
                <Table className="w-full min-w-[640px] text-left border-collapse">
                  <Table.Header>
                    <Table.Row className="border-b border-[var(--color-kumo-hairline)] bg-[var(--bg-surface)] text-[11px] uppercase tracking-[0.04em] font-medium text-[var(--text-muted)]">
                      <Table.Head className="px-4 py-2.5 table-pin-left">Date</Table.Head>
                      <Table.Head className="px-4 py-2.5">Category</Table.Head>
                      <Table.Head className="px-4 py-2.5">Note / description</Table.Head>
                      <Table.Head className="px-4 py-2.5 text-right table-pin-right-offset table-pin-right-edge">Amount</Table.Head>
                      <Table.Head className="px-3 py-2.5 w-10 text-right table-pin-right"></Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body className="divide-y divide-[var(--color-kumo-hairline)]">
                    {selectedEventTransactions.map(tx => (
                      <Table.Row
                        key={tx.id}
                        onClick={() => onEditTransaction(tx)}
                        className="hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      >
                        <Table.Cell className="px-4 py-2.5 whitespace-nowrap table-pin-left">
                          <span className="text-[13px] font-mono text-[var(--text-primary)]">
                            {new Date(tx.date).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })}
                          </span>
                          <span className="text-[11.5px] font-mono text-[var(--text-muted)] ml-2">
                            {new Date(tx.date).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="px-4 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <CategoryIcon
                              category={tx.category}
                              color={getCategoryColor(tx.category)}
                              size={15}
                              strokeWidth={1.5}
                            />
                            <span className="text-[13px] font-medium text-[var(--text-primary)]">
                              {tx.category}
                            </span>
                          </div>
                        </Table.Cell>
                        <Table.Cell className="px-4 py-2.5">
                          <span className="text-[13px] text-[var(--text-secondary)] line-clamp-1 max-w-[320px]">
                            {tx.note || <span className="text-[var(--text-muted)] italic">No note</span>}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="px-4 py-2.5 text-right whitespace-nowrap table-pin-right-offset table-pin-right-edge">
                          <span className="text-[13px] font-mono font-medium text-[var(--text-primary)]">
                            -{formatMoney(tx.amount, currencySymbol)}
                          </span>
                        </Table.Cell>
                        <Table.Cell
                          className="px-3 py-2.5 w-10 text-right whitespace-nowrap table-pin-right"
                          onClick={e => e.stopPropagation()}
                        >
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title="Remove from event"
                            onClick={() => handleUnlinkTransaction(tx.id)}
                          >
                            <LinkBreak size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
                </ScrollableTable>
              </div>

              {/* Mobile Rows */}
              <div className="md:hidden divide-y divide-[var(--border-default)]">
                {selectedEventTransactions.map(tx => (
                  <div
                    key={tx.id}
                    onClick={() => onEditTransaction(tx)}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <CategoryIcon
                          category={tx.category}
                          color={getCategoryColor(tx.category)}
                          size={14}
                          strokeWidth={1.5}
                        />
                        <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {tx.note || tx.category}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                        {tx.date.split('T')[0]} · {tx.category}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[13px] font-mono font-medium text-[var(--text-primary)]">
                        -{formatMoney(tx.amount, currencySymbol)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title="Remove from event"
                        onClick={e => {
                          e.stopPropagation();
                          handleUnlinkTransaction(tx.id);
                        }}
                      >
                        <LinkBreak size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="px-4 py-10 text-center space-y-3">
              <Flag size={22} strokeWidth={1.5} className="text-[var(--text-muted)] mx-auto" />
              <div>
                <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  No expenses in {ev.name} yet
                </p>
                <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                  Log a new expense directly or assign existing transactions from your ledger.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedTxIds([]);
                    setAssignSearch('');
                    setIsAssignOpen(true);
                  }}
                >
                  Assign existing
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus size={14} strokeWidth={1.5} />}
                  onClick={() =>
                    onAddTransactionRequest(TransactionType.EXPENSE, {
                      eventId: ev.id
                    })
                  }
                >
                  Log expense
                </Button>
              </div>
            </div>
          )}
          </LayerCard.Primary>
        </LayerCard>

        {/* Assign Existing Expenses Modal */}
        {isAssignOpen &&
          createPortal(
            <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4">
              <div className="fixed inset-0 bg-black/80" onClick={() => setIsAssignOpen(false)} />
              <div
                role="dialog"
                aria-modal="true"
                className="relative z-50 bg-[var(--bg-surface)] border border-[var(--border-default)] ring-1 ring-white/5 w-full max-w-[480px] rounded-t-[14px] sm:rounded-[8px] p-5 space-y-4 max-h-[85dvh] flex flex-col text-[var(--text-primary)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                      Assign existing expenses
                    </h3>
                    <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                      Select untagged expenses to move into <span className="text-[var(--text-primary)] font-medium">{ev.name}</span>.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setIsAssignOpen(false)}
                  >
                    <X size={16} strokeWidth={1.5} />
                  </Button>
                </div>

                <GlassInput
                  type="text"
                  placeholder="Search by note, category, or date..."
                  leftIcon={<Search size={14} strokeWidth={1.5} />}
                  value={assignSearch}
                  onChange={e => setAssignSearch(e.target.value)}
                />

                <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-default)] border-t border-b border-[var(--border-default)] min-h-[160px] max-h-[320px]">
                  {unassignedExpenses.length > 0 ? (
                    unassignedExpenses.map(tx => {
                      const checked = selectedTxIds.includes(tx.id);
                      return (
                        <div
                          key={tx.id}
                          onClick={() => toggleAssignSelect(tx.id)}
                          className="py-2.5 px-1 flex items-center justify-between gap-3 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <GlassCheckbox
                              checked={checked}
                              onChange={() => toggleAssignSelect(tx.id)}
                            />
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                                {tx.note || tx.category}
                              </div>
                              <div className="text-[11px] font-mono text-[var(--text-muted)]">
                                {tx.date.split('T')[0]} · {tx.category}
                              </div>
                            </div>
                          </div>
                          <span className="text-[13px] font-mono text-[var(--text-primary)] shrink-0">
                            -{formatMoney(tx.amount, currencySymbol)}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                      No untagged expenses match your search.
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[12px] font-mono text-[var(--text-muted)]">
                    {selectedTxIds.length} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsAssignOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={selectedTxIds.length === 0}
                      leftIcon={<Check size={14} strokeWidth={1.5} />}
                      onClick={handleConfirmAssignExisting}
                    >
                      Assign ({selectedTxIds.length})
                    </Button>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* Edit Event Modal */}
        <EventModal
          isOpen={isEventModalOpen}
          onClose={() => {
            setIsEventModalOpen(false);
            setEditingEvent(null);
          }}
          data={data}
          updateData={updateData}
          editingEvent={editingEvent}
          currencySymbol={currencySymbol}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW A: EVENTS OVERVIEW (/events)
  // =========================================================================
  return (
    <div className="animate-in fade-in duration-200 w-full mx-auto pb-12 space-y-5 select-none">
      {/* Page Header Outside Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] sm:text-[22px] font-semibold text-[var(--text-primary)]">
            Events &amp; occasions
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Track multi-category spending by trip, date, or occasion without skewing daily baselines.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<Plus size={14} strokeWidth={1.5} />}
          onClick={() => {
            setEditingEvent(null);
            setIsEventModalOpen(true);
          }}
          className="self-start sm:self-auto"
        >
          New event
        </Button>
      </div>

      {/* Underline Tab Bar (All / Active / Completed) */}
      <div className="border-b border-[var(--border-default)] flex items-center gap-6 pt-1">
        {(
          [
            { id: 'ALL', label: 'All', count: events.length },
            { id: 'ACTIVE', label: 'Active', count: activeCount },
            { id: 'COMPLETED', label: 'Completed', count: completedCount }
          ] as const
        ).map(tab => {
          const active = statusTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                Haptics.light();
                setStatusTab(tab.id);
              }}
              className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                active
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)] font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{tab.label}</span>
              <span className="text-[0.9em] font-mono text-[var(--text-muted)]">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* 3-Column KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <LayerCard>
          <LayerCard.Secondary>Total event spend</LayerCard.Secondary>
          <LayerCard.Primary className="p-4 space-y-1">
            <div className="text-[22px] font-mono font-semibold text-[var(--text-primary)]">
              {formatMoney(kpiStats.totalSpend, currencySymbol)}
            </div>
            <div className="text-[12px] text-[var(--text-muted)] font-mono">
              {events.length} {events.length === 1 ? 'event' : 'events'} · {kpiStats.totalLogs}{' '}
              {kpiStats.totalLogs === 1 ? 'expense' : 'expenses'}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        <LayerCard>
          <LayerCard.Secondary>Active Day Mode</LayerCard.Secondary>
          <LayerCard.Primary className="p-4 space-y-1">
            {kpiStats.activeRow ? (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedEventId(kpiStats.activeRow!.event.id)}
                  className="flex items-center gap-2 text-left group cursor-pointer"
                >
                  <span className="w-2 h-2 rounded-full bg-[var(--status-success-fg)] shrink-0" />
                  <span className="text-[15px] font-medium text-[var(--text-primary)] group-hover:underline truncate">
                    {kpiStats.activeRow.event.name}
                  </span>
                </button>
                <div className="text-[12px] text-[var(--text-muted)] font-mono">
                  {formatMoney(kpiStats.activeRow.summary.totalSpent, currencySymbol)}
                  {kpiStats.activeRow.summary.budget > 0
                    ? ` / ${formatMoney(kpiStats.activeRow.summary.budget, currencySymbol)}`
                    : ' · Auto-tagging new expenses'}
                </div>
              </>
            ) : (
              <>
                <div className="text-[15px] font-medium text-[var(--text-secondary)]">Inactive</div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Start an event to auto-group expenses
                </div>
              </>
            )}
          </LayerCard.Primary>
        </LayerCard>

        <LayerCard>
          <LayerCard.Secondary>Top event category</LayerCard.Secondary>
          <LayerCard.Primary className="p-4 space-y-1">
            {kpiStats.topCategory && kpiStats.topCategory.amount > 0 ? (
              <>
                <div className="text-[15px] font-medium text-[var(--text-primary)] truncate">
                  {kpiStats.topCategory.name}
                </div>
                <div className="text-[12px] text-[var(--text-muted)] font-mono">
                  {formatMoney(kpiStats.topCategory.amount, currencySymbol)} ({kpiStats.topCategory.percent}% of event spend)
                </div>
              </>
            ) : (
              <>
                <div className="text-[15px] font-medium text-[var(--text-secondary)]">No data yet</div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Spend breakdown by occasion type
                </div>
              </>
            )}
          </LayerCard.Primary>
        </LayerCard>
      </div>

      {/* Cross-Event Rollup by Occasion Type */}
      {eventTypeRollups.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.06em] font-medium text-[var(--text-muted)]">
              By occasion type
            </span>
            {categoryFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className="text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Show all types
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {eventTypeRollups.map(group => {
              const isSelected = categoryFilter === group.category;
              return (
                <button
                  key={group.category}
                  type="button"
                  onClick={() => {
                    Haptics.light();
                    setCategoryFilter(isSelected ? 'ALL' : group.category);
                  }}
                  className={`text-left p-3.5 rounded-[8px] border transition-colors cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-[var(--bg-surface-hover)] border-[var(--border-active)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-default)] hover:border-[var(--border-active)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {group.category}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                      {group.eventCount} {group.eventCount === 1 ? 'event' : 'events'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[16px] font-mono font-semibold text-[var(--text-primary)]">
                      {formatMoney(group.totalSpent, currencySymbol)}
                    </span>
                    <span className="text-[11.5px] font-mono text-[var(--text-secondary)]">
                      avg {formatMoney(group.avgPerEvent, currencySymbol)}/event
                    </span>
                  </div>
                  {group.topCategories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {group.topCategories.map(c => (
                        <span
                          key={c.name}
                          className="text-[10.5px] font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[5px] px-1.5 py-0.5"
                        >
                          {c.name} {c.percent}%
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Toolbar (GlassInput + GlassSelect) */}
      {events.length > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="flex-1">
            <GlassInput
              type="text"
              placeholder="Search events by name or category..."
              leftIcon={<Search size={14} strokeWidth={1.5} />}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <GlassSelect
              value={categoryFilter}
              onChange={setCategoryFilter}
              searchable={false}
              options={[
                { value: 'ALL', label: 'All categories' },
                ...EVENT_CATEGORIES.map(cat => ({ value: cat, label: cat }))
              ]}
              placeholder="All categories"
              className="w-full sm:w-[175px]"
            />

            <GlassSelect
              value={sortBy}
              onChange={val => setSortBy(val as SortOption)}
              searchable={false}
              options={[
                { value: 'date:desc', label: 'Newest first' },
                { value: 'spend:desc', label: 'Highest spend' },
                { value: 'count:desc', label: 'Most expenses' },
                { value: 'name:asc', label: 'Name A–Z' }
              ]}
              placeholder="Sort by"
              className="w-full sm:w-[155px]"
            />
          </div>
        </div>
      )}

      {/* Master Events Ledger (Cloudflare LayerCard Shell) */}
      {filteredRows.length > 0 ? (
        <LayerCard>
          <LayerCard.Secondary className="flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-[var(--text-primary)]">All events</span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}
            </span>
          </LayerCard.Secondary>

          <LayerCard.Primary className="p-0 overflow-hidden">

          {/* Desktop Table */}
          <div className="hidden md:block">
            <ScrollableTable hasPinnedColumns>
            <Table className="w-full min-w-[720px] text-left border-collapse">
              <Table.Header>
                <Table.Row className="border-b border-[var(--color-kumo-hairline)] bg-[var(--bg-surface)] text-[11px] uppercase tracking-[0.04em] font-medium text-[var(--text-muted)]">
                  <Table.Head className="px-4 py-2.5 table-pin-left">Event</Table.Head>
                  <Table.Head className="px-4 py-2.5">Category</Table.Head>
                  <Table.Head className="px-4 py-2.5">Dates</Table.Head>
                  <Table.Head className="px-4 py-2.5 text-right">Expenses</Table.Head>
                  <Table.Head className="px-4 py-2.5 w-40">Budget</Table.Head>
                  <Table.Head className="px-4 py-2.5 text-right">Total spent</Table.Head>
                  <Table.Head className="px-3 py-2.5 w-24 text-right table-pin-right table-pin-right-edge"></Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body className="divide-y divide-[var(--color-kumo-hairline)]">
                {filteredRows.map(({ event: ev, summary }) => (
                  <Table.Row
                    key={ev.id}
                    onClick={() => {
                      Haptics.light();
                      setSelectedEventId(ev.id);
                    }}
                    className="hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    <Table.Cell className="px-4 py-3 table-pin-left">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            ev.isActive ? 'bg-[var(--status-success-fg)]' : 'bg-[var(--border-active)]'
                          }`}
                        />
                        <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate max-w-[220px]">
                          {ev.name}
                        </span>
                      </div>
                    </Table.Cell>
                    <Table.Cell className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]">
                        {ev.category || 'Other'}
                      </span>
                    </Table.Cell>
                    <Table.Cell className="px-4 py-3 whitespace-nowrap font-mono text-[12px] text-[var(--text-secondary)]">
                      {ev.startDate}
                      {ev.endDate ? ` → ${ev.endDate}` : ev.isActive ? ' → Ongoing' : ''}
                    </Table.Cell>
                    <Table.Cell className="px-4 py-3 text-right whitespace-nowrap font-mono text-[12.5px] text-[var(--text-secondary)]">
                      {summary.transactionCount}
                    </Table.Cell>
                    <Table.Cell className="px-4 py-3">
                      {summary.budget > 0 ? (
                        <div className="space-y-1">
                          <div className="h-1.5 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                summary.isOverBudget
                                  ? 'bg-[var(--status-error-fg)]'
                                  : 'bg-[var(--text-primary)]'
                              }`}
                              style={{ width: `${Math.min(100, summary.budgetProgress)}%` }}
                            />
                          </div>
                          <div className="text-[10.5px] font-mono text-[var(--text-muted)]">
                            {Math.round(summary.budgetProgress)}% of {formatMoney(summary.budget, currencySymbol)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[12px] text-[var(--text-muted)]">—</span>
                      )}
                    </Table.Cell>
                    <Table.Cell className="px-4 py-3 text-right whitespace-nowrap font-mono text-[13.5px] font-medium text-[var(--text-primary)]">
                      {formatMoney(summary.totalSpent, currencySymbol)}
                    </Table.Cell>
                    <Table.Cell
                      className="px-3 py-3 text-right whitespace-nowrap table-pin-right table-pin-right-edge"
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title={ev.isActive ? 'End Day Mode' : 'Activate Day Mode'}
                          onClick={() => handleToggleDayMode(ev, !ev.isActive)}
                        >
                          {ev.isActive ? (
                            <StopCircle size={15} strokeWidth={1.5} className="text-[var(--status-error-fg)]" />
                          ) : (
                            <PlayCircle size={15} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="Edit event"
                          onClick={() => {
                            setEditingEvent(ev);
                            setIsEventModalOpen(true);
                          }}
                        >
                          <PencilSimple size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                        </Button>
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
            </ScrollableTable>
          </div>

          {/* Mobile Card Rows */}
          <div className="md:hidden divide-y divide-[var(--border-default)]">
            {filteredRows.map(({ event: ev, summary }) => (
              <div
                key={ev.id}
                onClick={() => {
                  Haptics.light();
                  setSelectedEventId(ev.id);
                }}
                className="p-4 space-y-2 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          ev.isActive ? 'bg-[var(--status-success-fg)]' : 'bg-[var(--border-active)]'
                        }`}
                      />
                      <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {ev.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[11.5px] text-[var(--text-muted)]">
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[10.5px]">
                        {ev.category || 'Other'}
                      </span>
                      <span className="font-mono">{ev.startDate}</span>
                      <span className="font-mono">{summary.transactionCount} logs</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[14px] font-mono font-medium text-[var(--text-primary)]">
                      {formatMoney(summary.totalSpent, currencySymbol)}
                    </span>
                    <CaretRight size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  </div>
                </div>
                {summary.budget > 0 && (
                  <div className="h-1 w-full bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        summary.isOverBudget ? 'bg-[var(--status-error-fg)]' : 'bg-[var(--text-primary)]'
                      }`}
                      style={{ width: `${Math.min(100, summary.budgetProgress)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          </LayerCard.Primary>
        </LayerCard>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] px-6 py-12 text-center space-y-3">
          <Flag size={22} strokeWidth={1.5} className="text-[var(--text-muted)] mx-auto" />
          <div>
            <p className="text-[14px] font-medium text-[var(--text-primary)]">
              {events.length === 0 ? 'No events created yet' : 'No matching events'}
            </p>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 max-w-[380px] mx-auto">
              {events.length === 0
                ? 'Start an event for a tour, date night, or trip to group multi-category expenses and isolate them from your daily spending baseline.'
                : 'Try adjusting your category filter or search query.'}
            </p>
          </div>
          {events.length === 0 && (
            <div className="pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus size={14} strokeWidth={1.5} />}
                onClick={() => {
                  setEditingEvent(null);
                  setIsEventModalOpen(true);
                }}
              >
                Start your first event
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      <EventModal
        isOpen={isEventModalOpen}
        onClose={() => {
          setIsEventModalOpen(false);
          setEditingEvent(null);
        }}
        data={data}
        updateData={updateData}
        editingEvent={editingEvent}
        currencySymbol={currencySymbol}
        onCreated={ev => setSelectedEventId(ev.id)}
      />
    </div>
  );
};
