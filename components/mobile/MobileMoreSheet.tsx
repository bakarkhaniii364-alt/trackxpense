import React from 'react';
import {
  ArrowDownRight,
  Calendar,
  Gear,
  HandCoins,
  Pulse,
  SignOut,
  Sliders,
  TrendUp,
  X,
  Flag,
  ChalkboardTeacher,
  Target
} from '@phosphor-icons/react';
import { AppData, ViewState } from '../../types';
import { Haptics } from '../../services/haptics';
import { BottomSheet } from '../shared/BottomSheet';

interface MobileMoreSheetProps {
  isOpen: boolean;
  currentView: ViewState;
  data: AppData;
  onClose: () => void;
  onSelectView: (view: ViewState, subTab?: string) => void;
  onLogout?: () => void;
}

export const MobileMoreSheet: React.FC<MobileMoreSheetProps> = ({
  isOpen,
  currentView,
  data,
  onClose,
  onSelectView,
  onLogout
}) => {
  const items: { id: ViewState; label: string; icon: React.ComponentType<any>; subTab?: string }[] = [
    { id: 'events', label: 'Events & Occasions', icon: Flag },
    { id: 'income', label: 'Income Streams', icon: ChalkboardTeacher },
    { id: 'goals', label: 'Goal Buckets', icon: Target },
    { id: 'debts', label: 'Debts & IOUs', icon: HandCoins },
    { id: 'analytics', label: 'Analytics', icon: Pulse },
    { id: 'control', label: 'Budgets & Categories', icon: Sliders },
    { id: 'provisions', label: 'Upcoming Expenses', icon: Calendar },
    { id: 'subscriptions', label: 'Subscriptions', icon: TrendUp },
    { id: 'identity', label: 'Profile & Settings', icon: Gear, subTab: 'general' }
  ];

  const handleSelect = (view: ViewState, subTab?: string) => {
    onSelectView(view, subTab);
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="More navigation"
      maxWidthClass="max-w-2xl"
      desktopCentered={false}
      zIndexClass="z-[var(--z-modal,600)]"
    >
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-3">
        {/* Account Header */}
        <div className="flex items-center justify-between px-1 pb-2.5 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-[8px] bg-[var(--bg-subtle)] border border-[var(--border-default)] flex items-center justify-center text-[14px] font-medium text-[var(--text-primary)] shrink-0">
              {data.profile?.name ? data.profile.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                {data.profile?.name || 'User'}
              </div>
              <div className="text-[12px] text-[var(--text-muted)] truncate">
                {data.wallets.find(w => w.id === data.currentWalletId)?.name || 'Active Wallet'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onPointerDown={() => Haptics.light()}
            onClick={onClose}
            aria-label="Close menu"
            className="w-10 h-10 rounded-[8px] border border-[var(--border-default)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-subtle)] transition-transform duration-100 ease-out cursor-pointer shrink-0"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        {/* Navigation Grid */}
        <div className="grid grid-cols-2 gap-2">
          {items.map(item => {
            const Icon = item.icon;
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onPointerDown={() => Haptics.light()}
                onClick={() => handleSelect(item.id, item.subTab)}
                className={`min-h-[48px] px-3 rounded-[8px] border flex items-center gap-2.5 text-left transition-transform duration-100 ease-out active:scale-[0.97] cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-surface-hover)] border-[var(--border-active)] text-[var(--text-primary)] font-medium'
                    : 'bg-[var(--bg-page)] border-[var(--border-default)] hover:border-[var(--border-active)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Icon size={17} strokeWidth={1.5} className="shrink-0" />
                <span className="text-[13px] truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {onLogout && (
          <div className="pt-1 border-t border-[var(--border-default)]">
            <button
              type="button"
              onPointerDown={() => Haptics.light()}
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="w-full min-h-[44px] px-3 rounded-[8px] flex items-center justify-between text-[13px] font-medium text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)] active:scale-[0.98] active:bg-[var(--status-error-bg)] transition-transform duration-100 ease-out cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <SignOut size={16} strokeWidth={1.5} />
                <span>Log out</span>
              </span>
              <ArrowDownRight size={13} className="opacity-60 -rotate-45" />
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
