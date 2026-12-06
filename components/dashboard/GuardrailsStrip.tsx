import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Lightning,
  Warning,
  CalendarBlank,
  ChalkboardTeacher
} from '@phosphor-icons/react';
import { AppData, ViewState } from '../../types';
import { GuardrailsEngine } from '../../services/GuardrailsEngine';
import { IncomeEngine } from '../../services/IncomeEngine';
import { Haptics } from '../../services/haptics';
import { LayerCard } from '../shared/LayerCard';
import { Modal } from '../shared/Modal';
import { GlassDateInput } from '../shared/CommonUI';
import { QuickPresetsBar } from './QuickPresetsBar';

interface GuardrailsStripProps {
  data: AppData;
  updateData: (partial: Partial<AppData>) => void;
  formatMoney: (val: number, sym: string) => string;
  onOpenSimulator: () => void;
  onNavigate?: (view: ViewState) => void;
}

export const GuardrailsStrip: React.FC<GuardrailsStripProps> = ({
  data,
  updateData,
  formatMoney,
  onOpenSimulator,
  onNavigate
}) => {
  const [isHorizonModalOpen, setIsHorizonModalOpen] = useState(false);
  const [fallbackDate, setFallbackDate] = useState(data.settings?.fallbackHorizonDate || '');

  const currency = data.settings.currencySymbol || '৳';
  const safe = useMemo(() => GuardrailsEngine.getSafeToSpend(data), [data]);
  const runway = useMemo(() => GuardrailsEngine.getDualRunway(data), [data]);

  const activeTuition = useMemo(
    () => (data.incomeStreams || []).find(s => s.mode === 'milestone' && !s.isArchived && !s.isPaused) || null,
    [data.incomeStreams]
  );

  const handleQuickPlusClass = () => {
    if (!activeTuition) return;
    Haptics.light();
    const updated = IncomeEngine.logClassSession(activeTuition);
    updateData({
      incomeStreams: (data.incomeStreams || []).map(s => (s.id === activeTuition.id ? updated : s))
    });
  };

  const handleSaveFallbackHorizon = () => {
    updateData({
      settings: {
        ...data.settings,
        fallbackHorizonDate: fallbackDate || undefined
      }
    });
    Haptics.success();
    setIsHorizonModalOpen(false);
  };

  return (
    <div className="space-y-2.5">
      {safe.needsEmergencyRaid && (
        <div className="bg-[var(--status-error-bg)] border border-[var(--status-error-fg)]/40 rounded-[8px] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)] min-w-0">
            <Warning size={15} strokeWidth={1.5} className="text-[var(--status-error-fg)] shrink-0" />
            <span className="truncate">
              Spendable pool is short by <span className="font-mono font-semibold">{formatMoney(safe.raidShortfall, currency)}</span> — dipped into reserved goal buckets.
            </span>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('goals')}
              className="btn btn--danger h-[26px] px-2.5 text-[11px] shrink-0"
            >
              Adjust bucket
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
        {/* 1. Daily Safe Limit */}
        <LayerCard className="px-3 py-2.5 sm:px-4 sm:py-3.5 flex flex-col justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-[11.5px] font-medium text-[var(--text-muted)] flex items-center gap-1 truncate">
              <ShieldCheck size={13} strokeWidth={1.5} className="shrink-0" />
              <span className="truncate">Daily safe limit</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setFallbackDate(data.settings?.fallbackHorizonDate || '');
                setIsHorizonModalOpen(true);
              }}
              className="text-[10.5px] sm:text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
              title="Set fallback target date when no payday is scheduled"
            >
              <CalendarBlank size={11} strokeWidth={1.5} />
              <span>{safe.horizonDays}d</span>
            </button>
          </div>
          <div>
            <div className="text-[16px] sm:text-[19px] font-semibold font-mono text-[var(--text-primary)] leading-tight">
              {data.settings.privacyMode ? '••••' : formatMoney(safe.dailySafeLimit, currency)}
              <span className="text-[10.5px] sm:text-[11.5px] font-sans font-normal text-[var(--text-muted)]">/d</span>
            </div>
            <div className="text-[10.5px] sm:text-[11.5px] text-[var(--text-secondary)] truncate mt-0.5">
              Pool {data.settings.privacyMode ? '••••' : formatMoney(safe.spendablePool, currency)}
            </div>
          </div>
        </LayerCard>

        {/* 2. Dual Runway (Lifestyle vs Survival) */}
        <LayerCard className="px-3 py-2.5 sm:px-4 sm:py-3.5 flex flex-col justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-[11.5px] font-medium text-[var(--text-muted)] truncate">Dual runway</span>
            {runway.isColdStart && (
              <span className="text-[9.5px] sm:text-[10px] font-mono px-1 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0">
                {runway.daysTracked}/14d
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <div>
              <span className="text-[10px] sm:text-[10.5px] text-[var(--text-muted)] block">Lifestyle</span>
              <span className="text-[15px] sm:text-[17px] font-semibold font-mono text-[var(--text-primary)] leading-tight">
                {runway.lifestyleDays >= 365 ? '365+d' : `${runway.lifestyleDays}d`}
              </span>
            </div>
            <div>
              <span className="text-[10px] sm:text-[10.5px] text-[var(--text-muted)] block">Survival</span>
              <span className="text-[15px] sm:text-[17px] font-semibold font-mono text-[var(--status-success-fg)] leading-tight">
                {runway.survivalDays >= 365 ? '365+d' : `${runway.survivalDays}d`}
              </span>
            </div>
          </div>
        </LayerCard>

        {/* 3. Quick Cockpit Actions (Can I Afford This? + Tuition +1 Class) */}
        <LayerCard className="col-span-2 md:col-span-1 px-3 py-2.5 sm:px-4 sm:py-3.5 flex flex-col justify-between gap-1.5 sm:gap-2">
          <span className="text-[11px] sm:text-[11.5px] font-medium text-[var(--text-muted)]">Quick guardrails</span>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                Haptics.light();
                onOpenSimulator();
              }}
              className="btn btn--outline h-[28px] sm:h-[30px] px-2.5 sm:px-3 text-[11.5px] sm:text-[12px] flex-1"
            >
              <Lightning size={12} strokeWidth={1.5} />
              <span>Can I afford this?</span>
            </button>
            {activeTuition && (
              <button
                type="button"
                onClick={handleQuickPlusClass}
                className="btn btn--primary h-[28px] sm:h-[30px] px-2.5 text-[11.5px] sm:text-[12px] shrink-0"
                title={`Log +1 class for ${activeTuition.name}`}
              >
                <ChalkboardTeacher size={12} strokeWidth={1.5} />
                <span>
                  +1 ({activeTuition.completedCount || 0}/{activeTuition.targetCount || 12})
                </span>
              </button>
            )}
          </div>
        </LayerCard>
      </div>

      {/* Phase 5: One-Tap Custom Presets + Gentle Monthly Backup Reminder */}
      <QuickPresetsBar data={data} updateData={updateData} formatMoney={formatMoney} />

      {/* Fallback Horizon Date Modal */}
      <Modal
        isOpen={isHorizonModalOpen}
        onClose={() => setIsHorizonModalOpen(false)}
        title="Safe-to-Spend horizon"
      >
        <div className="space-y-4">
          <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
            When you have an active income stream payday, Safe-to-Spend automatically divides by days until payday. When no payday is scheduled, set a custom target date (or leave empty to use end of month).
          </p>
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--text-primary)]">Fallback target date</label>
            <GlassDateInput value={fallbackDate} onChange={setFallbackDate} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            {fallbackDate && (
              <button
                type="button"
                onClick={() => {
                  setFallbackDate('');
                  updateData({ settings: { ...data.settings, fallbackHorizonDate: undefined } });
                  setIsHorizonModalOpen(false);
                }}
                className="btn btn--ghost h-[32px] px-3 text-[12px]"
              >
                Use month-end
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsHorizonModalOpen(false)}
              className="btn btn--outline h-[32px] px-3.5 text-[12px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveFallbackHorizon}
              className="btn btn--primary h-[32px] px-4 text-[12px]"
            >
              Save horizon
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
