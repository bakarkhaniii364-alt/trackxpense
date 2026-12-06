import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Wallet as WalletIcon, ShieldCheck, Trash, Flag, Tag } from '@phosphor-icons/react';
import { AppData, BudgetEvent, EVENT_CATEGORIES, EventCategory, Wallet } from '../../types';
import { Haptics } from '../../services/haptics';
import { GlassSelect, GlassDateInput, ToggleSwitch, GlassInput, CurrencyInput } from '../shared/CommonUI';

interface EventModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  editingEvent?: BudgetEvent | null;
  currencySymbol: string;
  onCreated?: (ev: BudgetEvent) => void;
}

const PRESET_EVENTS: Array<{ label: string; name: string; category: EventCategory }> = [
  { label: 'Tour with friends', name: 'Tour with friends', category: 'Tour & Travel' },
  { label: 'Date night', name: 'Date night', category: 'Date & Outing' },
  { label: 'Weekend trip', name: 'Weekend trip', category: 'Tour & Travel' },
  { label: 'Family outing', name: 'Family outing', category: 'Family' }
];

export const EventModal: React.FC<EventModalProps> = ({
  isOpen,
  onClose,
  data,
  updateData,
  editingEvent,
  currencySymbol,
  onCreated
}) => {
  const today = new Date().toISOString().split('T')[0];
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Tour & Travel');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState('');
  const [budget, setBudget] = useState('');
  const [walletId, setWalletId] = useState('');
  const [excludeFromBaseline, setExcludeFromBaseline] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingEvent) {
      setName(editingEvent.name);
      setCategory(editingEvent.category || 'Other');
      setStartDate(editingEvent.startDate || today);
      setEndDate(editingEvent.endDate || '');
      setBudget(editingEvent.budget ? String(editingEvent.budget) : '');
      setWalletId(editingEvent.walletId || '');
      setExcludeFromBaseline(editingEvent.excludeFromBaseline ?? true);
      setIsActive(editingEvent.isActive);
      setNote(editingEvent.note || '');
    } else {
      setName('');
      setCategory('Tour & Travel');
      setStartDate(today);
      setEndDate('');
      setBudget('');
      setWalletId('');
      setExcludeFromBaseline(true);
      setIsActive(true);
      setNote('');
    }
  }, [isOpen, editingEvent, today]);

  if (!isOpen) return null;

  const walletOptions = [
    {
      value: '',
      label: 'Any wallet',
      icon: <WalletIcon size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
    },
    ...(data.wallets || []).map((w: Wallet) => ({
      value: w.id,
      label: `${w.name}${w.type === 'GOAL' ? ' (Goal)' : ''}`,
      icon: <WalletIcon size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
    }))
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    Haptics.light();
    const parsedBudget = parseFloat(budget);
    const now = new Date().toISOString();
    const existingEvents = data.events || [];

    if (editingEvent) {
      const updated = existingEvents.map(ev => {
        if (ev.id === editingEvent.id) {
          return {
            ...ev,
            name: trimmed,
            category: category || 'Other',
            startDate,
            endDate: endDate || undefined,
            budget: !isNaN(parsedBudget) && parsedBudget > 0 ? parsedBudget : undefined,
            walletId: walletId || undefined,
            excludeFromBaseline,
            isActive,
            note: note.trim() || undefined,
            updated_at: now
          };
        }
        return isActive ? { ...ev, isActive: false } : ev;
      });
      updateData({ events: updated });
    } else {
      const newEvent: BudgetEvent = {
        id: `ev_${crypto.randomUUID()}`,
        name: trimmed,
        category: category || 'Other',
        startDate,
        endDate: endDate || undefined,
        budget: !isNaN(parsedBudget) && parsedBudget > 0 ? parsedBudget : undefined,
        walletId: walletId || undefined,
        excludeFromBaseline,
        isActive,
        note: note.trim() || undefined,
        updated_at: now
      };
      const baseEvents = isActive
        ? existingEvents.map(ev => ({ ...ev, isActive: false }))
        : existingEvents;
      updateData({ events: [newEvent, ...baseEvents] });
      if (onCreated) onCreated(newEvent);
    }

    onClose();
  };

  const handleDelete = () => {
    if (!editingEvent) return;
    Haptics.light();
    const remainingEvents = (data.events || []).filter(ev => ev.id !== editingEvent.id);
    const cleanedTransactions = (data.transactions || []).map(tx =>
      tx.eventId === editingEvent.id ? { ...tx, eventId: undefined } : tx
    );
    updateData({ events: remainingEvents, transactions: cleanedTransactions });
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/80 transition-opacity"
        onClick={() => {
          Haptics.light();
          onClose();
        }}
      />

      <form
        onSubmit={handleSave}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-modal-title"
        className="relative z-50 bg-[var(--bg-surface)] border border-[var(--border-default)] ring-1 ring-white/5 w-full max-w-[460px] rounded-t-[14px] rounded-b-none sm:rounded-[8px] px-5 sm:px-6 pt-3 sm:py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] max-h-[92dvh] overflow-y-auto space-y-4 animate-in zoom-in-95 duration-200 text-[var(--text-primary)]"
      >
        <div className="sm:hidden w-9 h-1 rounded-full bg-[var(--border-active)] mx-auto" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="event-modal-title" className="text-base font-semibold text-[var(--text-primary)]">
              {editingEvent ? 'Edit event' : 'Start an event / day mode'}
            </h3>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Group multi-category expenses under one trip, date, or occasion.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              Haptics.light();
              onClose();
            }}
            className="btn btn--ghost btn--icon-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Quick Presets */}
        {!editingEvent && (
          <div className="flex flex-wrap gap-1.5">
            {PRESET_EVENTS.map(p => {
              const selected = name === p.name;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    Haptics.light();
                    setName(p.name);
                    setCategory(p.category);
                  }}
                  className={`btn btn--xs ${selected ? 'btn--secondary is-active' : 'btn--outline'}`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Event Name & Category */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">Event name</label>
            <GlassInput
              type="text"
              required
              autoFocus
              placeholder="e.g. Cox's Bazar Tour..."
              value={name}
              onChange={e => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">Event category</label>
            <GlassSelect
              value={category}
              onChange={setCategory}
              searchable={false}
              options={EVENT_CATEGORIES.map(cat => ({
                value: cat,
                label: cat,
                icon: <Tag size={13} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              }))}
              placeholder="Select category"
            />
          </div>
        </div>

        {/* Dates */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">Start date</label>
            <GlassDateInput value={startDate} onChange={setStartDate} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">
              End date <span className="text-[var(--text-muted)] font-normal text-[12px]">(optional)</span>
            </label>
            <GlassDateInput value={endDate} onChange={setEndDate} />
          </div>
        </div>

        {/* Budget & Linked Wallet */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">
              Event budget <span className="text-[var(--text-muted)] font-normal text-[12px]">(optional)</span>
            </label>
            <CurrencyInput
              currencySymbol={currencySymbol}
              value={budget}
              onChange={setBudget}
              placeholder="0"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-[var(--text-primary)]">Linked wallet</label>
            <GlassSelect
              value={walletId}
              onChange={setWalletId}
              options={walletOptions}
              placeholder="Any wallet"
              searchable={false}
            />
          </div>
        </div>

        {/* Toggles (Honest TrackXpense ToggleSwitch primitives) */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  size={15}
                  strokeWidth={1.5}
                  className={excludeFromBaseline ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}
                />
                <span className="text-sm font-medium text-[var(--text-primary)]">
                  Exclude from daily baseline
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 pl-[23px]">
                Prevents one-off tour or date spend from skewing runway &amp; daily burn averages.
              </p>
            </div>
            <ToggleSwitch
              checked={excludeFromBaseline}
              onChange={setExcludeFromBaseline}
              ariaLabel="Exclude from daily baseline"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Flag
                  size={15}
                  strokeWidth={1.5}
                  className={isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}
                />
                <span className="text-sm font-medium text-[var(--text-primary)]">
                  Active Day Mode
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5 pl-[23px]">
                Auto-tag all new expenses to this event until you end it.
              </p>
            </div>
            <ToggleSwitch
              checked={isActive}
              onChange={setIsActive}
              ariaLabel="Active Day Mode"
            />
          </div>
        </div>

        {/* Footer Buttons (Honest TrackXpense 4-Tier Button System) */}
        <div className="flex items-center justify-between gap-2 pt-2">
          {editingEvent ? (
            <button
              type="button"
              onClick={handleDelete}
              className="btn btn--danger h-[32px] px-3 text-[12px]"
            >
              <Trash size={14} strokeWidth={1.5} />
              <span>Delete</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                Haptics.light();
                onClose();
              }}
              className="btn btn--outline h-[32px] px-3.5 text-[12px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="btn btn--primary h-[32px] px-4 text-[12px]"
            >
              {editingEvent ? 'Save changes' : isActive ? 'Start event' : 'Create event'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};
