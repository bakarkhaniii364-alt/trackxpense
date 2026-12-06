import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  Gauge,
  CalendarBlank,
  Clock,
  TrendUp
} from '@phosphor-icons/react';
import { AppData, EVENT_CATEGORIES, Transaction } from '../../types';
import { PacingAndHabitsEngine, TimeBlockKey } from '../../services/PacingAndHabitsEngine';
import { LayerCard } from '../shared/LayerCard';
import { CustomSelect } from '../shared/CustomSelect';
import { NoDataWave } from '../shared/NoDataWave';

interface Phase4InsightsSectionProps {
  data: AppData;
  includeOutliers: boolean;
  filteredTransactions: Transaction[];
  formatMoney: (val: number, sym: string) => string;
  currencySymbol: string;
}

const TIME_BLOCKS: Array<{ key: TimeBlockKey; short: string; hours: string }> = [
  { key: 'morning', short: 'Morning', hours: '5–11' },
  { key: 'afternoon', short: 'Afternoon', hours: '11–17' },
  { key: 'evening', short: 'Evening', hours: '17–23' },
  { key: 'late-night', short: 'Late Night', hours: '23–5' }
];

export const Phase4InsightsSection: React.FC<Phase4InsightsSectionProps> = ({
  data,
  includeOutliers,
  filteredTransactions,
  formatMoney,
  currencySymbol
}) => {
  const [eventTypeFilter, setEventTypeFilter] = useState<string>('ALL');

  const pacingRows = useMemo(
    () => PacingAndHabitsEngine.computeCategoryPacing(data, new Date(), includeOutliers),
    [data, includeOutliers]
  );

  const eventMoM = useMemo(
    () => PacingAndHabitsEngine.computeEventFrequencyVsIntensity(data, eventTypeFilter, 6),
    [data, eventTypeFilter]
  );

  const rollingBaseline = useMemo(
    () => PacingAndHabitsEngine.computeThreeMonthRollingBaseline(data, includeOutliers, 6),
    [data, includeOutliers]
  );

  const heatmap = useMemo(
    () => PacingAndHabitsEngine.computeTimeTriggerHeatmap(data, includeOutliers, filteredTransactions),
    [data, includeOutliers, filteredTransactions]
  );

  const hasEventData = eventMoM.some(p => p.instanceCount > 0 || p.totalSpent > 0);
  const hasBaselineData = rollingBaseline.points.some(p => p.spent > 0);

  return (
    <div className="pt-2 space-y-3.5">
      {/* Row A: Category Budget Pacing + Time & Day Trigger Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-stretch">
        {/* Category Pacing Bars (6 cols) */}
        <LayerCard className="lg:col-span-6 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Gauge size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              Monthly category pacing
            </span>
            {pacingRows.length > 0 && (
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                Month {pacingRows[0].monthElapsedPct}% elapsed
              </span>
            )}
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1">
            {pacingRows.length === 0 ? (
              <div className="py-8 text-center text-[12.5px] text-[var(--text-secondary)]">
                Set monthly category caps in Budgets to track % spent vs. % of month elapsed.
              </div>
            ) : (
              <div className="space-y-3.5">
                {pacingRows.map(row => (
                  <div key={row.category} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-[var(--text-primary)] truncate">{row.category}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)] capitalize">
                          {row.policy}
                        </span>
                        {row.rolloverAmount > 0 && (
                          <span className="text-[10px] font-mono text-[var(--status-success-fg)]">
                            +{formatMoney(row.rolloverAmount, currencySymbol)} carry
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[12px] text-[var(--text-secondary)] shrink-0">
                        <span
                          className={
                            row.status === 'exceeded'
                              ? 'text-[var(--status-error-fg)] font-semibold'
                              : row.status === 'ahead'
                                ? 'text-[var(--status-warning-fg)] font-semibold'
                                : 'text-[var(--text-primary)]'
                          }
                        >
                          {row.pctSpent}%
                        </span>{' '}
                        ({formatMoney(row.spent, currencySymbol)} / {formatMoney(row.effectiveCap, currencySymbol)})
                      </span>
                    </div>

                    {/* Progress track with vertical marker at monthElapsedPct */}
                    <div className="relative h-2 w-full bg-[var(--bg-subtle)] rounded-full overflow-visible">
                      <div
                        className={`h-full rounded-full transition-all ${
                          row.status === 'exceeded'
                            ? 'bg-[var(--status-error-fg)]'
                            : row.status === 'ahead'
                              ? 'bg-[var(--status-warning-fg)]'
                              : 'bg-[var(--status-success-fg)]'
                        }`}
                        style={{ width: `${Math.min(100, row.pctSpent)}%` }}
                      />
                      <div
                        className="absolute -top-0.5 -bottom-0.5 w-[2px] bg-[var(--text-primary)]/80 rounded-full pointer-events-none"
                        style={{ left: `${Math.min(99, Math.max(1, row.monthElapsedPct))}%` }}
                        title={`Month ${row.monthElapsedPct}% elapsed`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </LayerCard.Primary>
        </LayerCard>

        {/* Time & Day Leak Heatmap (6 cols) */}
        <LayerCard className="lg:col-span-6 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Clock size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              Non-essential trigger heatmap
            </span>
            {heatmap.topLeak && (
              <span className="text-[11px] font-mono text-[var(--status-warning-fg)]">
                Top leak: {heatmap.topLeak.dayType} · {heatmap.topLeak.label}
              </span>
            )}
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1 flex flex-col justify-between gap-3">
            <div className="grid grid-cols-2 gap-3 text-[12px]">
              <div className="px-3 py-2 rounded-[6px] bg-[var(--bg-subtle)]/50 border border-[var(--border-default)] flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Weekday</span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {formatMoney(heatmap.weekdayTotal, currencySymbol)}
                </span>
              </div>
              <div className="px-3 py-2 rounded-[6px] bg-[var(--bg-subtle)]/50 border border-[var(--border-default)] flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Weekend</span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {formatMoney(heatmap.weekendTotal, currencySymbol)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-1.5 text-[10.5px] font-mono text-[var(--text-muted)]">
                <div />
                {TIME_BLOCKS.map(tb => (
                  <div key={tb.key} className="text-center">
                    <div>{tb.short}</div>
                    <div className="text-[9.5px] opacity-75">{tb.hours}</div>
                  </div>
                ))}
              </div>

              {(['weekday', 'weekend'] as const).map(dayType => (
                <div key={dayType} className="grid grid-cols-5 gap-1.5 items-center">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)] capitalize">
                    {dayType}
                  </div>
                  {TIME_BLOCKS.map(tb => {
                    const cell = heatmap.cells.find(c => c.dayType === dayType && c.block === tb.key);
                    const amt = cell?.amount || 0;
                    const intensity = cell?.intensity || 0;
                    const bgOpacity = amt > 0 ? Math.max(0.14, intensity * 0.72) : 0;
                    return (
                      <div
                        key={tb.key}
                        title={`${dayType} ${tb.short}: ${formatMoney(amt, currencySymbol)} (${cell?.count || 0} entries)`}
                        className="h-[46px] rounded-[6px] border border-[var(--border-default)] flex flex-col items-center justify-center px-1 text-center transition-colors"
                        style={
                          amt > 0
                            ? { backgroundColor: `rgba(246, 130, 31, ${bgOpacity})` }
                            : { backgroundColor: 'var(--bg-page)' }
                        }
                      >
                        <span className="text-[11px] font-mono font-semibold text-[var(--text-primary)] truncate max-w-full">
                          {amt > 0 ? formatMoney(amt, currencySymbol) : '—'}
                        </span>
                        {cell && cell.count > 0 && (
                          <span className="text-[9.5px] font-mono text-[var(--text-secondary)]">{cell.count}x</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </LayerCard.Primary>
        </LayerCard>
      </div>

      {/* Row B: MoM Event Frequency vs Intensity + 3-Month Rolling Baseline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-stretch">
        {/* MoM Event Frequency vs Intensity (6 cols) */}
        <LayerCard className="lg:col-span-6 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 truncate">
              <CalendarBlank size={14} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
              Event frequency vs. intensity (MoM)
            </span>
            <CustomSelect
              value={eventTypeFilter}
              onChange={setEventTypeFilter}
              options={[
                { value: 'ALL', label: 'All event types' },
                ...EVENT_CATEGORIES.map(c => ({ value: c, label: c }))
              ]}
              size="sm"
              className="w-[150px]"
            />
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1 flex flex-col justify-between gap-3">
            <p className="text-[11.5px] text-[var(--text-muted)]">
              Bars = number of instances per month · Line = average cost per instance
            </p>
            <div className="h-[185px] w-full">
              {hasEventData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={eventMoM} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(255, 255, 255, 0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <YAxis
                      yAxisId="left"
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-default)',
                        borderRadius: '6px',
                        fontSize: '12px'
                      }}
                      formatter={(val: any, name: any) =>
                        name === 'Avg / instance' ? [formatMoney(Number(val), currencySymbol), name] : [val, name]
                      }
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="instanceCount"
                      name="Instances"
                      fill="#3b82f6"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="avgCostPerInstance"
                      name="Avg / instance"
                      stroke="#F6821F"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#F6821F' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <NoDataWave height={170} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>

        {/* 3-Month Rolling Baseline (6 cols) */}
        <LayerCard className="lg:col-span-6 flex flex-col">
          <LayerCard.Secondary className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <TrendUp size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              3-month rolling baseline
            </span>
            {rollingBaseline.driftPct !== null && (
              <span
                className={`text-[11px] font-mono ${
                  rollingBaseline.driftPct > 10
                    ? 'text-[var(--status-error-fg)]'
                    : rollingBaseline.driftPct < -5
                      ? 'text-[var(--status-success-fg)]'
                      : 'text-[var(--text-secondary)]'
                }`}
              >
                {rollingBaseline.driftPct > 0 ? `+${rollingBaseline.driftPct}%` : `${rollingBaseline.driftPct}%`} vs 3-mo avg
              </span>
            )}
          </LayerCard.Secondary>
          <LayerCard.Primary className="p-4 flex-1 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[var(--text-secondary)]">
                Baseline avg:{' '}
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {formatMoney(rollingBaseline.currentBaselineAvg, currencySymbol)}/mo
                </span>
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {includeOutliers ? 'Including outliers' : 'Outliers excluded'}
              </span>
            </div>
            <div className="h-[185px] w-full">
              {hasBaselineData ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={rollingBaseline.points} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(255, 255, 255, 0.06)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <YAxis
                      orientation="right"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--ds-font-mono)' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-default)',
                        borderRadius: '6px',
                        fontSize: '12px'
                      }}
                      formatter={(val: any, name: any) => [formatMoney(Number(val), currencySymbol), name]}
                    />
                    <Bar
                      dataKey="spent"
                      name="Monthly spend"
                      fill="rgba(161, 161, 170, 0.35)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={26}
                    />
                    <Line
                      type="monotone"
                      dataKey="rolling3MoAvg"
                      name="3-mo rolling avg"
                      stroke="#22c55e"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#22c55e' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <NoDataWave height={170} />
              )}
            </div>
          </LayerCard.Primary>
        </LayerCard>
      </div>
    </div>
  );
};
