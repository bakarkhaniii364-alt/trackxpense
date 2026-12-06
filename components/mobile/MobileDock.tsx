import React from 'react';
import {
  ClockCounterClockwise,
  List,
  Plus,
  Sliders,
  SquaresFour
} from '@phosphor-icons/react';
import { ViewState } from '../../types';
import { AiStarIcon } from '../shared/AiStarIcon';
import { Haptics } from '../../services/haptics';

interface MobileDockProps {
  currentView: ViewState;
  enableAi?: boolean;
  isDrawerOpen: boolean;
  onSelectView: (view: ViewState) => void;
  onAddTransaction: () => void;
  onOpenDrawer: () => void;
}

export const MobileDock: React.FC<MobileDockProps> = ({
  currentView,
  enableAi = false,
  isDrawerOpen,
  onSelectView,
  onAddTransaction,
  onOpenDrawer
}) => {
  const isMoreActive =
    isDrawerOpen ||
    ['events', 'income', 'goals', 'debts', 'analytics', 'provisions', 'subscriptions', 'identity'].includes(currentView) ||
    (enableAi && currentView === 'control');

  const navItemClass = (active: boolean) =>
    `flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[38px] py-0.5 rounded-[8px] transition-transform duration-100 ease-out active:scale-95 active:bg-[var(--bg-surface-hover)] cursor-pointer select-none ${
      active
        ? 'text-[var(--text-primary)]'
        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="flex-none w-full mobile-chrome-dock px-2 pb-[env(safe-area-inset-bottom,0px)] z-40 select-none"
    >
      <div className="w-full max-w-2xl mx-auto h-[50px] flex items-center justify-between gap-0.5">
        {/* 1. Home */}
        <button
          type="button"
          aria-label="Home"
          aria-current={currentView === 'dashboard' && !isDrawerOpen ? 'page' : undefined}
          onPointerDown={() => Haptics.light()}
          onClick={() => onSelectView('dashboard')}
          className={navItemClass(currentView === 'dashboard' && !isDrawerOpen)}
        >
          <SquaresFour size={17} weight={currentView === 'dashboard' && !isDrawerOpen ? 'fill' : 'regular'} />
          <span className="text-[9.5px] font-medium leading-none tracking-[0.01em]">Home</span>
        </button>

        {/* 2. Ledger */}
        <button
          type="button"
          aria-label="Ledger"
          aria-current={currentView === 'history' && !isDrawerOpen ? 'page' : undefined}
          onPointerDown={() => Haptics.light()}
          onClick={() => onSelectView('history')}
          className={navItemClass(currentView === 'history' && !isDrawerOpen)}
        >
          <ClockCounterClockwise size={17} weight={currentView === 'history' && !isDrawerOpen ? 'bold' : 'regular'} />
          <span className="text-[9.5px] font-medium leading-none tracking-[0.01em]">Ledger</span>
        </button>

        {/* 3. Center Quick Log */}
        <div className="flex-1 flex items-center justify-center">
          <button
            type="button"
            onPointerDown={() => Haptics.light()}
            onClick={onAddTransaction}
            aria-label="Add transaction"
            title="Add transaction"
            style={{ padding: 0 }}
            className="btn btn--primary btn--icon !w-[40px] !h-[32px] rounded-[8px] flex items-center justify-center cursor-pointer active:scale-95 transition-transform duration-100 ease-out"
          >
            <Plus size={16} weight="bold" className="shrink-0" />
          </button>
        </div>

        {/* 4. RabbAi (if enabled) or Budgets */}
        {enableAi ? (
          <button
            type="button"
            aria-label="RabbAi"
            aria-current={currentView === 'rabbai' && !isDrawerOpen ? 'page' : undefined}
            onPointerDown={() => Haptics.light()}
            onClick={() => onSelectView('rabbai')}
            className={navItemClass(currentView === 'rabbai' && !isDrawerOpen)}
          >
            <AiStarIcon size={17} strokeWidth={1.5} />
            <span className="text-[9.5px] font-medium leading-none tracking-[0.01em]">RabbAi</span>
          </button>
        ) : (
          <button
            type="button"
            aria-label="Budgets"
            aria-current={currentView === 'control' && !isDrawerOpen ? 'page' : undefined}
            onPointerDown={() => Haptics.light()}
            onClick={() => onSelectView('control')}
            className={navItemClass(currentView === 'control' && !isDrawerOpen)}
          >
            <Sliders size={17} weight={currentView === 'control' && !isDrawerOpen ? 'fill' : 'regular'} />
            <span className="text-[9.5px] font-medium leading-none tracking-[0.01em]">Budgets</span>
          </button>
        )}

        {/* 5. More (Sheet) */}
        <button
          type="button"
          aria-label="More"
          aria-expanded={isDrawerOpen}
          onPointerDown={() => Haptics.light()}
          onClick={onOpenDrawer}
          className={navItemClass(isMoreActive)}
        >
          <List size={17} weight={isMoreActive ? 'bold' : 'regular'} />
          <span className="text-[9.5px] font-medium leading-none tracking-[0.01em]">More</span>
        </button>
      </div>
    </nav>
  );
};
