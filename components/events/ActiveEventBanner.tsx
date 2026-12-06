import React, { useState, useMemo } from 'react';
import {
  Flag,
  Plus,
  StopCircle,
  ShieldCheck,
  ArrowRight
} from '@phosphor-icons/react';
import { AppData } from '../../types';
import { PredictiveEngine } from '../../services/PredictiveEngine';
import { Haptics } from '../../services/haptics';
import { Button } from '../shared/CommonUI';
import { EventModal } from './EventModal';

interface ActiveEventBannerProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
  currencySymbol: string;
  onOpenEvents?: (eventId?: string) => void;
}

export const ActiveEventBanner: React.FC<ActiveEventBannerProps> = ({
  data,
  updateData,
  formatMoney,
  currencySymbol,
  onOpenEvents
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const events = data.events || [];
  const activeEvent = useMemo(() => events.find(e => e.isActive) || null, [events]);

  const activeSummary = useMemo(
    () => (activeEvent ? PredictiveEngine.getEventSummary(data, activeEvent.id) : null),
    [data, activeEvent]
  );

  const handleEndActiveEvent = () => {
    if (!activeEvent) return;
    Haptics.light();
    const today = new Date().toISOString().split('T')[0];
    const endedId = activeEvent.id;
    const updated = events.map(e =>
      e.id === endedId
        ? { ...e, isActive: false, endDate: e.endDate || today, updated_at: new Date().toISOString() }
        : e
    );
    updateData({ events: updated });
    if (onOpenEvents) onOpenEvents(endedId);
  };

  return (
    <>
      {activeEvent && activeSummary ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[var(--status-success-fg)] shrink-0 mt-1.5 sm:mt-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Day Mode
                </span>
                <button
                  type="button"
                  onClick={() => onOpenEvents?.(activeEvent.id)}
                  className="text-[13.5px] font-medium text-[var(--text-primary)] hover:underline truncate cursor-pointer"
                >
                  {activeEvent.name}
                </button>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]">
                  {activeEvent.category || 'Other'}
                </span>
                {activeEvent.excludeFromBaseline && (
                  <span className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
                    <ShieldCheck size={12} strokeWidth={1.5} />
                    Isolated
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5 text-[12px] text-[var(--text-secondary)]">
                <span className="font-mono text-[var(--text-primary)]">
                  {formatMoney(activeSummary.totalSpent, currencySymbol)}
                  {activeSummary.budget > 0 && (
                    <span className="text-[var(--text-muted)]">
                      {' '}/ {formatMoney(activeSummary.budget, currencySymbol)}
                    </span>
                  )}
                </span>
                <span className="text-[var(--text-muted)]">
                  {activeSummary.transactionCount} {activeSummary.transactionCount === 1 ? 'expense' : 'expenses'} · auto-tagging new logs
                </span>
              </div>
              {activeSummary.budget > 0 && (
                <div className="h-1 w-full max-w-[240px] bg-[var(--bg-subtle)] rounded-full overflow-hidden mt-2">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      activeSummary.isOverBudget ? 'bg-[var(--status-error-fg)]' : 'bg-[var(--text-primary)]'
                    }`}
                    style={{ width: `${Math.min(100, activeSummary.budgetProgress)}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenEvents && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                rightIcon={<ArrowRight size={13} strokeWidth={1.5} />}
                onClick={() => onOpenEvents(activeEvent.id)}
              >
                Open event
              </Button>
            )}
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<StopCircle size={14} strokeWidth={1.5} />}
              onClick={handleEndActiveEvent}
            >
              End
            </Button>
          </div>
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Flag size={15} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
            <div className="text-[12.5px] text-[var(--text-secondary)] truncate">
              <span className="text-[var(--text-primary)] font-medium">Day Mode</span>
              <span className="hidden sm:inline"> — Group tour, date, or trip expenses across categories.</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenEvents && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenEvents()}
              >
                {events.length > 0 ? `Events (${events.length})` : 'Events'}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Plus size={13} strokeWidth={1.5} />}
              onClick={() => setIsModalOpen(true)}
            >
              Start event
            </Button>
          </div>
        </div>
      )}

      <EventModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        data={data}
        updateData={updateData}
        currencySymbol={currencySymbol}
      />
    </>
  );
};
