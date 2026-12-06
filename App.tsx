import React, { useState, useEffect, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { Transaction, ViewState, TransactionType, AppData, Wallet, WalletType, Debt, TransactionTemplate, DebtPayment, Category, CategoryItem, ThemeOption } from './types';
import { PredictiveEngine } from './services/PredictiveEngine';
import { LedgerEngine } from './services/LedgerEngine';
import * as StorageService from './services/storage';
import { AddTransactionModal } from './components/AddTransactionModal';
import { DesktopDashboard } from './components/pc/DesktopDashboard';
import { MobileDashboard } from './components/mobile/MobileDashboard';
import { MobileDock } from './components/mobile/MobileDock';
import { MobileMoreSheet } from './components/mobile/MobileMoreSheet';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { VaultLock } from './components/VaultLock';
import { loadRabbAiConversations, saveRabbAiConversations, RabbAiConversation } from './services/rabbAiService';

// Route Code-Splitting with React.lazy
const RabbAiView = React.lazy(() => import('./components/views/RabbAiView').then(m => ({ default: m.RabbAiView })));
const HistoryView = React.lazy(() => import('./components/HistoryView').then(m => ({ default: m.HistoryView })));
const EventsView = React.lazy(() => import('./components/events/EventsView').then(m => ({ default: m.EventsView })));
const IncomeStreamsView = React.lazy(() => import('./components/IncomeStreamsView').then(m => ({ default: m.IncomeStreamsView })));
const GoalsView = React.lazy(() => import('./components/GoalsView').then(m => ({ default: m.GoalsView })));
const DebtView = React.lazy(() => import('./components/DebtView').then(m => ({ default: m.DebtView })));
const AnalyticsView = React.lazy(() => import('./components/AnalyticsView').then(m => ({ default: m.AnalyticsView })));
const DesktopIdentity = React.lazy(() => import('./components/pc/DesktopManagement').then(m => ({ default: m.DesktopIdentity })));
const DesktopControl = React.lazy(() => import('./components/pc/DesktopManagement').then(m => ({ default: m.DesktopControl })));
const ProvisioningCenter = React.lazy(() => import('./components/ProvisioningCenter').then(m => ({ default: m.ProvisioningCenter })));
import { SubscriptionManager } from './components/SubscriptionManager';
import { PrivacyPolicyView } from './components/views/PrivacyPolicyView';
import { ContactView } from './components/views/ContactView';
import { SecurityPolicyView } from './components/views/SecurityPolicyView';
import { TermsOfServiceView } from './components/views/TermsOfServiceView';
import { OnboardingModal } from './components/OnboardingModal';
import { StealthOverlay } from './components/StealthOverlay';
import { CommandPalette } from './components/CommandPalette';
import { PrivacyShield } from './services/crypto';
import { Haptics } from './services/haptics';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style as StatusBarStyle } from '@capacitor/status-bar';
import { Sidebar } from './components/Sidebar';
import { 
  Trash as Trash2, 
  CaretDown as ChevronDown, 
  X, PlusCircle, Check,
  Plus, Pulse as Activity, WarningCircle as AlertCircle,
  CaretLeft as ChevronLeft, CaretRight as ChevronRight,
  SquaresFour as LayoutGrid, TrendUp as TrendingUp, ArrowDownRight, HandCoins, Sliders, Calendar, UserCircle, MagnifyingGlass as Search, Info,
  Eye, EyeSlash as EyeOff, Sparkle, List, ClockCounterClockwise, Wallet as WalletIcon, Key, NotePencil
} from '@phosphor-icons/react';
import { AiStarIcon } from './components/shared/AiStarIcon';
import { SpotifyIcon } from './components/shared/SpotifyIcon';
import { parseCurrentRoute, subscribeToRoutes, navigateTo } from './src/services/router';
import { CategoryIcon } from './components/shared/CategoryIcon';
import { getDateTime, formatMoney } from './utils/formatters';
import { AppSkeleton } from './components/ui/Skeletons';
import { useAuth } from './hooks/useAuth';
import { AuthScreen } from './components/AuthScreen';
import { syncEngine } from './services/SyncEngine';
import { VaultBackupService } from './services/vaultBackup';
import { ExchangeRateService } from './services/ExchangeRateService';
import { AuditLogger } from './services/auditLog';
import { validateAmount, sanitizeNote } from './utils/validation';

import { DeleteConfirmationModal, UnsavedChangesModal, DeleteConversationModal } from './components/shared/ConfirmModals';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useRecurringEngine } from './hooks/useRecurringEngine';
import { useNetWorth } from './hooks/useNetWorth';
import { useStreaks } from './hooks/useStreaks';

export default function App() {
  const { user, loading: authLoading, continueAsGuest, isAuthenticated, signOut } = useAuth();
  const mainRef = React.useRef<HTMLElement>(null);
  
  // Router-driven state
  const initialRoute = parseCurrentRoute();
  const [view, setView] = useState<ViewState>(initialRoute.view);
  const [activeSubTab, setActiveSubTab] = useState<string | undefined>(initialRoute.subTab);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addModalData, setAddModalData] = useState<{ type: TransactionType, category?: string, amount?: number, note?: string, eventId?: string }>({ type: TransactionType.EXPENSE });
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);
  
  const [data, setData] = useState<AppData | null>(null);
  const dataRef = useRef<AppData | null>(null);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);

  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    isOpen: boolean;
    id: string | null;
    itemDetails?: { title?: string; amount?: string | number; category?: string; date?: string };
  }>({ isOpen: false, id: null });
  const [deleteConvModal, setDeleteConvModal] = useState<{
    isOpen: boolean;
    convId: string | null;
    title: string;
    loggedCount: number;
    loggedTxIds: string[];
  }>({ isOpen: false, convId: null, title: '', loggedCount: 0, loggedTxIds: [] });
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 768);

  const [isDirty, setIsDirty] = useState(false);
  const [pendingView, setPendingView] = useState<ViewState | null>(null);
  const [isUnsavedModalOpen, setIsUnsavedModalOpen] = useState(false);

  const [isLocked, setIsLocked] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [walletSearchQuery, setWalletSearchQuery] = useState('');
  const [isCreateWalletModalOpen, setIsCreateWalletModalOpen] = useState(false);
  const [createWalletStep, setCreateWalletStep] = useState<1 | 2>(1);
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletCurrency, setNewWalletCurrency] = useState('$');
  const [newWalletIsGoal, setNewWalletIsGoal] = useState(false);
  const [newWalletIncludeInSpendable, setNewWalletIncludeInSpendable] = useState(true);
  const [newWalletTarget, setNewWalletTarget] = useState<number>(0);
  const [newWalletColor, setNewWalletColor] = useState<ThemeOption>('amber');
  const [isStealthActive, setIsStealthActive] = useState(false);
  const [undoToast, setUndoToast] = useState<{ tx: Transaction; expiresAt: number } | null>(null);

  // RabbAi Conversation & Query State
  const [conversations, setConversations] = useState<RabbAiConversation[]>(() => loadRabbAiConversations());
  const [activeConvId, setActiveConvId] = useState<string>(() => {
    const loaded = loadRabbAiConversations();
    return loaded[0]?.id || '';
  });
  const [rabbaiPendingQuery, setRabbaiPendingQuery] = useState<{ text: string; image?: string } | null>(null);
  const [isRabbaiConvDropdownOpen, setIsRabbaiConvDropdownOpen] = useState(false);
  const rabbaiDropdownRef = useRef<HTMLDivElement>(null);
  const rabbaiDesktopDropdownRef = useRef<HTMLDivElement>(null);

  const activeRabbAiConv = conversations.find(c => c.id === activeConvId) || conversations[0];

  const handleCreateNewRabbAiConversation = () => {
    Haptics.light();
    const newConv: RabbAiConversation = {
      id: `conv_${Date.now()}`,
      title: 'New conversation',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const updated = [newConv, ...conversations];
    setConversations(updated);
    saveRabbAiConversations(updated);
    setActiveConvId(newConv.id);
    setIsRabbaiConvDropdownOpen(false);
    return newConv.id;
  };

  const handleOpenRabbAiWithQuery = (q: { text: string; image?: string }) => {
    Haptics.light();
    const newConvId = `conv_${Date.now()}`;
    const newConv: RabbAiConversation = {
      id: newConvId,
      title: q.text ? q.text.slice(0, 32) : 'New conversation',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    const updated = [newConv, ...conversations];
    setConversations(updated);
    saveRabbAiConversations(updated);
    setActiveConvId(newConvId);
    setRabbaiPendingQuery(q);
    requestViewChange('rabbai');
  };

  const requestDeleteRabbAiConversation = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    Haptics.light();
    const targetConv = conversations.find(c => c.id === id);
    if (!targetConv) return;

    // Identify all transactions logged during this conversation
    const loggedTxIds = (targetConv.messages || [])
      .map(m => m.extractedTransaction?.loggedTransactionId)
      .filter((txId): txId is string => Boolean(txId));

    // Check how many of those logged transactions currently exist in ledger
    const existingCount = data?.transactions?.filter(t => loggedTxIds.includes(t.id)).length || 0;

    setDeleteConvModal({
      isOpen: true,
      convId: id,
      title: targetConv.title || 'Conversation',
      loggedCount: existingCount,
      loggedTxIds
    });
    setIsRabbaiConvDropdownOpen(false);
  };

  const handleConfirmDeleteConv = (deleteLogs: boolean) => {
    if (!deleteConvModal.convId) return;
    const id = deleteConvModal.convId;
    Haptics.light();

    // If user explicitly chose "Delete Chat & Logs", delete those transactions too
    if (deleteLogs && deleteConvModal.loggedTxIds.length > 0 && data) {
      const txIdsToDelete = new Set(deleteConvModal.loggedTxIds);
      const updatedTransactions = data.transactions.filter(t => !txIdsToDelete.has(t.id));
      updateData({ transactions: updatedTransactions });
      deleteConvModal.loggedTxIds.forEach(txId => {
        AuditLogger.log('TX_DELETE', txId, 'Deleted transaction from RabbAi conversation rollback', user?.id);
      });
    }

    const filtered = conversations.filter(c => c.id !== id);
    if (filtered.length === 0 || activeConvId === id) {
      const existingEmpty = filtered.find(c => (c.messages || []).length === 0);
      if (existingEmpty) {
        setConversations(filtered);
        saveRabbAiConversations(filtered);
        setActiveConvId(existingEmpty.id);
      } else {
        const fresh: RabbAiConversation = {
          id: `conv_${Date.now()}`,
          title: 'New conversation',
          messages: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        const updatedList = [fresh, ...filtered];
        setConversations(updatedList);
        saveRabbAiConversations(updatedList);
        setActiveConvId(fresh.id);
      }
    } else {
      setConversations(filtered);
      saveRabbAiConversations(filtered);
    }

    setDeleteConvModal({
      isOpen: false,
      convId: null,
      title: '',
      loggedCount: 0,
      loggedTxIds: []
    });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        (!rabbaiDropdownRef.current || !rabbaiDropdownRef.current.contains(target)) &&
        (!rabbaiDesktopDropdownRef.current || !rabbaiDesktopDropdownRef.current.contains(target))
      ) {
        setIsRabbaiConvDropdownOpen(false);
      }
    };
    if (isRabbaiConvDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isRabbaiConvDropdownOpen]);

  const [visualViewportHeight, setVisualViewportHeight] = useState<number | null>(null);
  const [isMobileInputFocused, setIsMobileInputFocused] = useState(false);
  const baselineViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 0
  );
  const lastViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 0
  );

  const isMobileKeyboardOpen =
    !isDesktop &&
    (isMobileInputFocused ||
      (visualViewportHeight !== null &&
        typeof window !== 'undefined' &&
        Math.max(window.innerHeight, baselineViewportHeightRef.current) - visualViewportHeight > 120));

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isTextEntryElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'hidden'].includes(type);
      }
      return false;
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth < 768 && isTextEntryElement(e.target)) {
        setIsMobileInputFocused(true);
      }
    };

    const handleFocusOut = () => {
      // Wait one tick so focus moving directly between two inputs doesn't flicker the dock
      window.setTimeout(() => {
        if (!isTextEntryElement(document.activeElement)) {
          setIsMobileInputFocused(false);
        }
      }, 60);
    };

    const handleVisualViewportChange = () => {
      const vv = window.visualViewport;
      if (!vv) return;

      if (window.innerWidth < 768) {
        // Reset baseline on orientation/width change, or expand baseline when keyboard closes
        if (Math.abs(window.innerWidth - lastViewportWidthRef.current) > 40) {
          lastViewportWidthRef.current = window.innerWidth;
          baselineViewportHeightRef.current = Math.max(window.innerHeight, vv.height);
        } else if (!isTextEntryElement(document.activeElement) && vv.height > baselineViewportHeightRef.current) {
          baselineViewportHeightRef.current = vv.height;
        }
        setVisualViewportHeight(vv.height);
        // Prevent outer window and document scrolling when virtual keyboard opens
        if (window.scrollY !== 0) window.scrollTo(0, 0);
        if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
        if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
        // Only lock mainRef scrollTop in RabbAi chat view; other views must preserve scroll position when typing
        if (view === 'rabbai' && mainRef.current && mainRef.current.scrollTop !== 0) {
          mainRef.current.scrollTop = 0;
        }
      } else {
        setVisualViewportHeight(null);
        setIsMobileInputFocused(false);
      }
    };

    const handleWindowScroll = () => {
      if (view === 'rabbai' && window.innerWidth < 768) {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
        if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
        if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.visualViewport?.addEventListener('resize', handleVisualViewportChange);
    window.visualViewport?.addEventListener('scroll', handleVisualViewportChange);
    window.addEventListener('scroll', handleWindowScroll, { passive: true });
    handleVisualViewportChange();

    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.visualViewport?.removeEventListener('resize', handleVisualViewportChange);
      window.visualViewport?.removeEventListener('scroll', handleVisualViewportChange);
      window.removeEventListener('scroll', handleWindowScroll);
    };
  }, [view]);

  // Notification Toast State
  const [notificationToast, setNotificationToast] = useState<{ message: string; type?: 'error' | 'success' | 'info' } | null>(null);

  const showToast = (message: string, type: 'error' | 'success' | 'info' = 'error') => {
    setNotificationToast({ message, type });
    Haptics.warning();
  };

  useEffect(() => {
    if (!notificationToast) return;
    const timer = setTimeout(() => setNotificationToast(null), 4000);
    return () => clearTimeout(timer);
  }, [notificationToast]);

  useEffect(() => {
    if (!undoToast) return;
    const remaining = undoToast.expiresAt - Date.now();
    if (remaining <= 0) {
      setUndoToast(null);
      return;
    }
    const timer = setTimeout(() => setUndoToast(null), remaining);
    return () => clearTimeout(timer);
  }, [undoToast]);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    
    // Subscribe to router navigation events
    const unsubscribe = subscribeToRoutes((route) => {
      setView(route.view);
      if (route.subTab) {
        setActiveSubTab(route.subTab);
      }
    });

    return () => {
      window.removeEventListener('resize', handleResize);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const initializeData = async () => {
      if (!user) {
        // If not logged in, just load whatever is in IndexedDB
        const localData = await StorageService.getAppData();
        dataRef.current = localData;
        setData(localData);
        if (localData.settings.vaultPasscode && localData.settings.isVaultLocked) {
          setIsLocked(true);
        }
        return;
      }

      // If user is logged in:
      const needsMigration = localStorage.getItem('tx_needs_migration') === 'true';
      const localData = await StorageService.getAppData();

      if (localData?.settings?.hasOnboarded) {
        dataRef.current = localData;
        setData(localData);
      }

      // Phase 4: Automated daily local snapshot (100% on-device ring buffer)
      if (localData?.settings?.autoDailySnapshots !== false) {
        VaultBackupService.ensureDailySnapshot(localData).catch(() => {});
      }

      // Phase 4: Local-only sovereign mode skips all cloud sync
      if (localData?.settings?.localOnlyMode) {
        dataRef.current = localData;
        setData(localData);
        return;
      }

      // Flush any pending local writes BEFORE pulling from cloud so reload never clobbers recent edits
      if (!needsMigration) {
        await syncEngine.flush();
      }

      if (needsMigration) {
        console.log('Migrating guest data to Supabase for user:', user.id);
        
        // 1. Add all wallets to sync queue
        for (const wallet of localData.wallets) {
          await syncEngine.push('wallets', 'INSERT', wallet);
        }
        // 2. Add all transactions to sync queue
        for (const tx of localData.transactions) {
          await syncEngine.push('transactions', 'INSERT', tx);
        }
        // 3. Add all debts to sync queue
        for (const debt of localData.debts) {
          await syncEngine.push('debts', 'INSERT', debt);
        }
        // 4. Add all provisions to sync queue
        for (const prov of localData.provisions) {
          await syncEngine.push('provisions', 'INSERT', prov);
        }
        // 5. Add all templates to sync queue
        for (const tpl of localData.templates) {
          await syncEngine.push('templates', 'INSERT', tpl);
        }
        // 6. Add all recurring rules to sync queue
        for (const rule of (localData.recurringRules || [])) {
          await syncEngine.push('subscriptions', 'INSERT', rule);
        }
        // 7. Add all categories to sync queue
        for (const cat of localData.categories) {
          await syncEngine.push('categories', 'INSERT', cat);
        }
        // 8. Update profile and settings
        await syncEngine.push('users', 'UPDATE', { ...localData.profile, id: user.id });
        await syncEngine.push('settings', 'UPDATE', { ...localData.settings, user_id: user.id });

        localStorage.removeItem('tx_needs_migration');
        await syncEngine.flush();
      }

      // Check if local queue still has unsynced writes (e.g. offline); never overwrite unsynced edits
      const hasUnsyncedLocal = await syncEngine.hasPendingChanges();
      if (hasUnsyncedLocal) {
        dataRef.current = localData;
        setData(localData);
        return;
      }

      // Now, pull fresh consolidated data from the cloud
      const cloudData = await syncEngine.pull(user.id);

      if (cloudData) {
        // Save cloud data to local IndexedDB and update state
        await StorageService.saveAppData(cloudData);
        dataRef.current = cloudData;
        setData(cloudData);
        if (cloudData.settings.vaultPasscode && cloudData.settings.isVaultLocked) {
          setIsLocked(true);
        }
      } else {
        // If there's no data on the server (e.g. new user sign up), 
        // save the local data (which has default onboarding or migrated data) to server
        await syncEngine.push('users', 'UPDATE', { ...localData.profile, id: user.id });
        await syncEngine.push('settings', 'UPDATE', { ...localData.settings, user_id: user.id });
        await syncEngine.flush();
        dataRef.current = localData;
        setData(localData);
      }
    };

    initializeData();
  }, [user]);

  useEffect(() => {
    if (user && !dataRef.current?.settings?.localOnlyMode) {
        syncEngine.initializeRealtime(user.id, async () => {
            if (dataRef.current?.settings?.localOnlyMode || syncEngine.shouldIgnoreRealtimeEcho() || await syncEngine.hasPendingChanges()) {
                return;
            }
            const cloudData = await syncEngine.pull(user.id);
            if (cloudData) {
                await StorageService.saveAppData(cloudData);
                dataRef.current = cloudData;
                setData(cloudData);
            }
        });
    }
  }, [user]);

  useEffect(() => {
    if (mainRef.current) {
        mainRef.current.scrollTop = 0;
    }
    // Update browser title
    const titles: Record<string, string> = {
      dashboard: 'Dashboard',
      rabbai: 'RabbAi Assistant',
      history: 'History',
      events: 'Events',
      analytics: 'Analytics',
      debts: 'Debts',
      identity: 'Profile Settings',
      control: 'Budgets & Categories',
      provisions: 'Upcoming Expenses',
      subscriptions: 'Subscriptions',
      'privacy-policy': 'Privacy Policy',
      'security-policy': 'Security Policy',
      'terms-of-service': 'Terms of Service',
      menu: 'Menu'
    };
    document.title = `${titles[view] || 'Finance'} | TrackXpense`;
    
    // Sync canonical route with view and subTab
    navigateTo(view, activeSubTab, { replace: true });
  }, [view, activeSubTab]);

  // Global Keyboard Shortcuts
  // Global Navigation Hotkeys & Stealth Panic Listeners
  useKeyboardShortcuts({
    isDesktop,
    stealthModeEnabled: data?.settings.stealthModeEnabled,
    stealthHotkey: data?.settings.stealthHotkey,
    isStealthActive,
    setIsStealthActive,
    onOpenAdd: () => setIsAddOpen(true),
    onNavigate: (newView) => requestViewChange(newView),
    onToggleCommandPalette: () => setIsCommandPaletteOpen(prev => !prev)
  });

  useEffect(() => {
    if (data) {
      StorageService.saveAppData(data);
      const isDark = !!data.settings.darkMode;
      const classes = [
        'theme-orange',
        isDark ? '' : 'light-mode',
        isDesktop ? 'desktop-ui' : ''
      ].filter(Boolean).join(' ');
      document.body.className = classes;
      document.documentElement.setAttribute('data-mode', isDark ? 'dark' : 'light');
      document.documentElement.setAttribute('data-theme', 'kumo');

      // Sync browser chrome theme-color meta tags with active app theme
      const themeBg = isDark ? '#030303' : '#FAFAFA';
      const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
      if (themeMetas.length > 0) {
        themeMetas.forEach((meta) => {
          meta.setAttribute('content', themeBg);
        });
      } else {
        const meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = themeBg;
        document.head.appendChild(meta);
      }

      // Sync native Capacitor StatusBar when running on iOS/Android
      if (Capacitor.isNativePlatform()) {
        StatusBar.setStyle({ style: isDark ? StatusBarStyle.Dark : StatusBarStyle.Light }).catch(() => {});
        StatusBar.setBackgroundColor({ color: themeBg }).catch(() => {});
      }
    }
  }, [data, isDesktop]);

  const hasEntityChanged = (prevObj: any, nextObj: any): boolean => {
    if (prevObj === nextObj) return false;
    if (!prevObj || !nextObj) return true;
    if (prevObj.updated_at && nextObj.updated_at) {
      return prevObj.updated_at !== nextObj.updated_at;
    }
    const prevKeys = Object.keys(prevObj);
    const nextKeys = Object.keys(nextObj);
    if (prevKeys.length !== nextKeys.length) return true;
    for (const k of prevKeys) {
      if (prevObj[k] !== nextObj[k]) {
        if (typeof prevObj[k] === 'object' && prevObj[k] !== null) {
          if (JSON.stringify(prevObj[k]) !== JSON.stringify(nextObj[k])) return true;
        } else {
          return true;
        }
      }
    }
    return false;
  };

  const updateData = (newData: Partial<AppData>) => {
    const prev = dataRef.current;
    if (!prev) return;

    const next: AppData = { ...prev, ...newData };
    dataRef.current = next;
    setData(next);
    StorageService.saveAppData(next);

    if (user && !next.settings?.localOnlyMode) {
      // 1. Wallets diff
      if (newData.wallets && newData.wallets !== prev.wallets) {
        const prevMap = new Map(prev.wallets.map(w => [w.id, w]));
        const nextMap = new Map(newData.wallets.map(w => [w.id, w]));
        newData.wallets.forEach(w => {
          const prevW = prevMap.get(w.id);
          if (!prevW) {
            syncEngine.push('wallets', 'INSERT', w);
          } else if (hasEntityChanged(prevW, w)) {
            syncEngine.push('wallets', 'UPDATE', w);
          }
        });
        prev.wallets.forEach(w => {
          if (!nextMap.has(w.id)) {
            syncEngine.push('wallets', 'DELETE', w);
          }
        });
      }

      // 2. Transactions diff
      if (newData.transactions && newData.transactions !== prev.transactions) {
        const prevMap = new Map(prev.transactions.map(t => [t.id, t]));
        const nextMap = new Map(newData.transactions.map(t => [t.id, t]));
        newData.transactions.forEach(t => {
          const prevT = prevMap.get(t.id);
          if (!prevT) {
            syncEngine.push('transactions', 'INSERT', t);
          } else if (hasEntityChanged(prevT, t)) {
            syncEngine.push('transactions', 'UPDATE', t);
          }
        });
        prev.transactions.forEach(t => {
          if (!nextMap.has(t.id)) {
            syncEngine.push('transactions', 'DELETE', t);
          }
        });
      }

      // 3. Debts diff
      if (newData.debts && newData.debts !== prev.debts) {
        const prevMap = new Map(prev.debts.map(d => [d.id, d]));
        const nextMap = new Map(newData.debts.map(d => [d.id, d]));
        newData.debts.forEach(d => {
          const prevD = prevMap.get(d.id);
          if (!prevD) {
            syncEngine.push('debts', 'INSERT', d);
          } else if (hasEntityChanged(prevD, d)) {
            syncEngine.push('debts', 'UPDATE', d);
          }
        });
        prev.debts.forEach(d => {
          if (!nextMap.has(d.id)) {
            syncEngine.push('debts', 'DELETE', d);
          }
        });
      }

      // 4. Recurring Rules diff
      if (newData.recurringRules && newData.recurringRules !== prev.recurringRules) {
        const prevMap = new Map((prev.recurringRules || []).map(r => [r.id, r]));
        const nextMap = new Map((newData.recurringRules || []).map(r => [r.id, r]));
        (newData.recurringRules || []).forEach(r => {
          const prevR = prevMap.get(r.id);
          if (!prevR) {
            syncEngine.push('subscriptions', 'INSERT', r);
          } else if (hasEntityChanged(prevR, r)) {
            syncEngine.push('subscriptions', 'UPDATE', r);
          }
        });
        (prev.recurringRules || []).forEach(r => {
          if (!nextMap.has(r.id)) {
            syncEngine.push('subscriptions', 'DELETE', r);
          }
        });
      }

      // 5. Provisions diff
      if (newData.provisions && newData.provisions !== prev.provisions) {
        const prevMap = new Map(prev.provisions.map(p => [p.id, p]));
        const nextMap = new Map(newData.provisions.map(p => [p.id, p]));
        newData.provisions.forEach(p => {
          const prevP = prevMap.get(p.id);
          if (!prevP) {
            syncEngine.push('provisions', 'INSERT', p);
          } else if (hasEntityChanged(prevP, p)) {
            syncEngine.push('provisions', 'UPDATE', p);
          }
        });
        prev.provisions.forEach(p => {
          if (!nextMap.has(p.id)) {
            syncEngine.push('provisions', 'DELETE', p);
          }
        });
      }

      // 6. Templates diff
      if (newData.templates && newData.templates !== prev.templates) {
        const prevMap = new Map(prev.templates.map(t => [t.id, t]));
        const nextMap = new Map(newData.templates.map(t => [t.id, t]));
        newData.templates.forEach(t => {
          const prevT = prevMap.get(t.id);
          if (!prevT) {
            syncEngine.push('templates', 'INSERT', t);
          } else if (hasEntityChanged(prevT, t)) {
            syncEngine.push('templates', 'UPDATE', t);
          }
        });
        prev.templates.forEach(t => {
          if (!nextMap.has(t.id)) {
            syncEngine.push('templates', 'DELETE', t);
          }
        });
      }

      // 7. Balance Snapshots diff
      if (newData.balanceHistory && newData.balanceHistory !== prev.balanceHistory) {
        const snapWalletId = next.currentWalletId || next.wallets?.[0]?.id || 'main';
        const prevMap = new Map<string, any>(prev.balanceHistory.map(b => [b.date, b] as [string, any]));
        const nextMap = new Map<string, any>(newData.balanceHistory.map(b => [b.date, b] as [string, any]));
        newData.balanceHistory.forEach(b => {
          const prevB = prevMap.get(b.date);
          if (!prevB) {
            syncEngine.push('balance_snapshots', 'INSERT', { amount: b.amount, date: b.date, walletId: snapWalletId });
          } else if (prevB.amount !== b.amount) {
            syncEngine.push('balance_snapshots', 'UPDATE', { amount: b.amount, date: b.date, walletId: snapWalletId });
          }
        });
        prev.balanceHistory.forEach(b => {
          if (!nextMap.has(b.date)) {
            syncEngine.push('balance_snapshots', 'DELETE', { id: `snap_${snapWalletId}_${b.date}`, date: b.date });
          }
        });
      }

      // 8. Settings diff
      if (newData.settings && JSON.stringify(prev.settings) !== JSON.stringify(newData.settings)) {
        syncEngine.push('settings', 'UPDATE', newData.settings);
      }

      // 9. Profile diff
      if (newData.profile && JSON.stringify(prev.profile) !== JSON.stringify(newData.profile)) {
        syncEngine.push('users', 'UPDATE', newData.profile);
      }

      // 10. Categories diff
      if (newData.categories && newData.categories !== prev.categories) {
        const prevMap = new Map(prev.categories.map(c => [c.id, c]));
        const nextMap = new Map(newData.categories.map(c => [c.id, c]));
        newData.categories.forEach(c => {
          const prevC = prevMap.get(c.id);
          if (!prevC) {
            syncEngine.push('categories', 'INSERT', c);
          } else if (hasEntityChanged(prevC, c)) {
            syncEngine.push('categories', 'UPDATE', c);
          }
        });
        prev.categories.forEach(c => {
          if (!nextMap.has(c.id)) {
            syncEngine.push('categories', 'DELETE', c);
          }
        });
      }
    }
  };

  // Net Worth Snapshot Logic with Multi-Currency Normalization
  useNetWorth({ data, updateData });

  // Recurring Transaction Engine with Visibility & Heartbeat Interval
  useRecurringEngine({ data, updateData });

  // Spending Streaks Engine
  useStreaks({ data, updateData });

  const PUBLIC_VIEWS: ViewState[] = ['privacy-policy', 'security-policy', 'terms-of-service', 'contact'];

  useEffect(() => {
     if (!isAuthenticated && !PUBLIC_VIEWS.includes(view)) {
         setView('dashboard');
         navigateTo('dashboard');
     }
  }, [isAuthenticated]);

  // Handle modal-specific back button behavior
  useEffect(() => {
     const onPopState = (e: PopStateEvent) => {
        let handled = false;
        
        if (isSidebarOpen) { setIsSidebarOpen(false); handled = true; } 
        else if (isWalletModalOpen) { setIsWalletModalOpen(false); handled = true; } 
        else if (isAddOpen) { setIsAddOpen(false); setEditingTx(null); handled = true; } 
        else if (deleteConfirmation.isOpen) { setDeleteConfirmation({ isOpen: false, id: null }); handled = true; } 
        else if (isUnsavedModalOpen) { setIsUnsavedModalOpen(false); handled = true; }

        if (handled) {
            window.history.pushState(null, '', window.location.href);
        }
     };

     window.addEventListener('popstate', onPopState);
     return () => window.removeEventListener('popstate', onPopState);
  }, [isSidebarOpen, isWalletModalOpen, isAddOpen, deleteConfirmation, isUnsavedModalOpen, view]);

  const handleOnboardingComplete = (name: string, balance: number, dailyGoal: number, currencySymbol?: string, enableAi: boolean = false, essentialDailyEstimate: number = 0) => {
      if (!data) return;
      
      let newTransactions = [...data.transactions];
      
      // Create initial balance transaction if amount > 0
      if (balance > 0) {
          const initTx: Transaction = {
              id: crypto.randomUUID(),
              amount: balance,
              type: TransactionType.INCOME,
              category: 'Other',
              date: new Date().toISOString(),
              note: 'Initial Balance Adjustment',
              walletId: data.currentWalletId
          };
          newTransactions = [initTx, ...newTransactions];
      }

      const updatedSettings = { 
        ...data.settings, 
        hasOnboarded: true,
        enableAiParsing: enableAi,
        ...(currencySymbol ? { currencySymbol } : {})
      };

      const updatedWallets = currencySymbol 
        ? data.wallets.map((w, idx) => idx === 0 ? { ...w, currency: currencySymbol } : w)
        : data.wallets;

      updateData({
          profile: {
            ...data.profile,
            name: name || 'User',
            dailyGoal: dailyGoal || 0,
            lifestyleDailyEstimate: dailyGoal || 0,
            essentialDailyEstimate: essentialDailyEstimate || 0
          },
          settings: updatedSettings,
          wallets: updatedWallets,
          transactions: newTransactions
      });
  };

  const handleAddWallet = (name: string, type: WalletType, target: number, currency?: string, color?: ThemeOption, includeInSpendable?: boolean) => {
    if (!data) return;
    const newWallet: Wallet = {
      id: crypto.randomUUID(),
      name,
      type,
      targetAmount: target,
      currency,
      color,
      includeInSpendable: includeInSpendable !== undefined ? includeInSpendable : type !== 'GOAL',
      updated_at: new Date().toISOString()
    };
    updateData({ wallets: [...data.wallets, newWallet], currentWalletId: newWallet.id });
    setIsWalletModalOpen(false);
  };

  const handleDeleteWallet = (id: string) => {
    if (!data) return;
    const remaining = data.wallets.filter(w => w.id !== id);
    if (remaining.length === 0) return; // never delete the last wallet
    const newCurrentId = id === data.currentWalletId ? remaining[0].id : data.currentWalletId;
    updateData({ wallets: remaining, currentWalletId: newCurrentId });
  };

  const handleAiAddCategory = (cat: Omit<import('./types').CategoryItem, 'id'>) => {
    if (!data) return;
    const newCat: import('./types').CategoryItem = { ...cat, id: `cat_${crypto.randomUUID()}`, isSystem: false };
    updateData({ categories: [...(data.categories || []), newCat] });
  };

  const handleAiDeleteCategory = (id: string) => {
    if (!data) return;
    updateData({ categories: data.categories.filter(c => c.id !== id) });
  };

  const handleAiMergeCategory = (fromId: string, intoId: string) => {
    if (!data) return;
    const fromCat = data.categories.find(c => c.id === fromId);
    const intoCat = data.categories.find(c => c.id === intoId);
    if (!fromCat || !intoCat) return;
    // Remap all transactions from `from` to `into`
    const updatedTransactions = data.transactions.map(t =>
      t.category === fromCat.name ? { ...t, category: intoCat.name, updated_at: new Date().toISOString() } : t
    );
    // Remove the merged-from category
    const updatedCategories = data.categories.filter(c => c.id !== fromId);
    updateData({ transactions: updatedTransactions, categories: updatedCategories });
  };

  const handleDeleteTransactionById = (id: string) => {
    const current = dataRef.current;
    if (!current) return;
    updateData({ transactions: current.transactions.filter(t => t.id !== id) });
    AuditLogger.log('TX_DELETE', id, 'Deleted transaction from RabbAi rollback', user?.id);
  };

  const handleAddTransaction = (t: Transaction) => {
    const current = dataRef.current;
    if (!current) return;
    
    const valid = validateAmount(t.amount);
    if (!valid.isValid) {
      showToast(valid.error || 'Invalid amount');
      return;
    }

    // Phase 1: Auto-tag to active Event / Day Mode if expense has no explicit eventId
    const activeEvent = (current.events || []).find(e => e.isActive);
    const resolvedEventId =
      t.eventId === ''
        ? undefined
        : t.eventId !== undefined
          ? t.eventId
          : t.type === TransactionType.EXPENSE && activeEvent
            ? activeEvent.id
            : undefined;

    const newTx: Transaction = { 
      ...t, 
      id: t.id ? String(t.id) : crypto.randomUUID(),
      amount: valid.sanitizedAmount, 
      note: sanitizeNote(t.note),
      eventId: resolvedEventId,
      updated_at: new Date().toISOString() 
    };

    // Auto-create category if it does not exist in categories list
    let updatedCategories = current.categories || [];
    const normalizedCategory = (t.category || '').trim();
    if (normalizedCategory) {
      const catExists = updatedCategories.some(
        c => c.name.trim().toLowerCase() === normalizedCategory.toLowerCase()
      );
      if (!catExists) {
        const newCategoryItem: CategoryItem = {
          id: `cat_${crypto.randomUUID()}`,
          name: normalizedCategory,
          type: t.type === TransactionType.INCOME ? TransactionType.INCOME : TransactionType.EXPENSE,
          icon: 'Tag',
          color: '#6366f1',
          isSystem: false
        };
        updatedCategories = [...updatedCategories, newCategoryItem];
      }
    }

    // Auto-Taxonomy update
    let newMap = { ...current.lastUsedCategoryMap };
    if (t.note) {
        newMap[t.note.trim().toLowerCase()] = t.category;
    }

    updateData({ 
        transactions: [newTx, ...current.transactions],
        categories: updatedCategories,
        lastUsedCategoryMap: newMap
    });
    AuditLogger.log('TX_CREATE', newTx.id, `Created ${newTx.type} of ${newTx.amount} (${newTx.category})`, user?.id);
    
    setIsAddOpen(false);
    Haptics.success();
  };

  const handleAddTransactionBatch = (txs: Transaction[]) => {
    const current = dataRef.current;
    if (!current || txs.length === 0) return;

    const sanitized: Transaction[] = txs
      .map(t => {
        const valid = validateAmount(t.amount);
        if (!valid.isValid) return null;
        return {
          ...t,
          id: t.id ? String(t.id) : crypto.randomUUID(),
          amount: valid.sanitizedAmount,
          note: sanitizeNote(t.note),
          updated_at: new Date().toISOString()
        } as Transaction;
      })
      .filter((x): x is Transaction => x !== null);

    if (sanitized.length === 0) return;
    updateData({ transactions: [...sanitized, ...current.transactions] });
    AuditLogger.log('TX_CREATE', sanitized[0].id, `Created batch of ${sanitized.length} transactions`, user?.id);
    setIsAddOpen(false);
    Haptics.success();
  };

  const handleSaveTemplate = (template: Omit<TransactionTemplate, 'id'>) => {
      if (!data) return;
      const valid = validateAmount(template.amount);
      const newTemplate = { 
        ...template, 
        amount: valid.isValid ? valid.sanitizedAmount : template.amount, 
        id: crypto.randomUUID(), 
        updated_at: new Date().toISOString() 
      };
      updateData({ templates: [newTemplate, ...data.templates] });
  };

  const handleDeleteTemplate = (id: string) => {
      if (!data) return;
      const tpl = data.templates.find(t => t.id === id);
      updateData({ templates: data.templates.filter(tpl => tpl.id !== id) });
  };

  const handleDebtPayment = (debtId: string, payment: Omit<DebtPayment, 'id'>) => {
      if (!data) return;
      const valid = validateAmount(payment.amount);
      if (!valid.isValid) {
        showToast(valid.error || 'Invalid payment amount');
        return;
      }
      const newPayment = { ...payment, amount: valid.sanitizedAmount, id: crypto.randomUUID() };
      const updatedDebts = data.debts.map(d => {
          if (d.id === debtId) {
              const updatedDebt = { 
                  ...d, 
                  payments: [...(d.payments || []), newPayment],
                  updated_at: new Date().toISOString()
              };
              const totalPaid = updatedDebt.payments.reduce((sum, p) => sum + p.amount, 0);
              updatedDebt.isSettled = totalPaid >= d.amount;
              return updatedDebt;
          }
          return d;
      });
      AuditLogger.log('DEBT_PAY', debtId, `Payment of ${newPayment.amount} logged`, user?.id);
      updateData({ debts: updatedDebts });
  };
  
  const handleEditTransaction = (updatedTx: Transaction) => {
      if (!data) return;
      const valid = validateAmount(updatedTx.amount);
      if (!valid.isValid) {
        showToast(valid.error || 'Invalid amount');
        return;
      }
      const tx = { 
        ...updatedTx, 
        amount: valid.sanitizedAmount, 
        note: sanitizeNote(updatedTx.note), 
        updated_at: new Date().toISOString() 
      };
      const updatedTransactions = data.transactions.map(t => t.id === tx.id ? tx : t);
      AuditLogger.log('TX_UPDATE', tx.id, `Updated ${tx.type} of ${tx.amount} (${tx.category})`, user?.id);
      updateData({ transactions: updatedTransactions });
      setIsAddOpen(false);
      setEditingTx(null);
  };

  const triggerDeleteConfirmation = (id: string) => {
    const tx = data?.transactions.find(t => t.id === id);
    setDeleteConfirmation({
      isOpen: true,
      id,
      itemDetails: tx ? {
        title: tx.note || tx.category,
        amount: `${data?.settings.currencySymbol || '$'}${tx.amount.toFixed(2)}`,
        category: tx.category,
        date: tx.date
      } : undefined
    });
  };

  const handleAddDebt = (debt: Debt) => {
      if (!data) return;
      const valid = validateAmount(debt.amount);
      if (!valid.isValid) {
        showToast(valid.error || 'Invalid debt amount');
        return;
      }
      const newDebt = { ...debt, amount: valid.sanitizedAmount, updated_at: new Date().toISOString() };
      AuditLogger.log('DEBT_CREATE', newDebt.id, `Created debt for ${newDebt.person} of ${newDebt.amount}`, user?.id);
      updateData({ debts: [newDebt, ...data.debts] });
  };

  const handleTransfer = async (amount: number, fromId: string, toId: string, note: string, dateStr: string, fee: number = 0) => {
    if (!data) return;

    const valid = validateAmount(amount);
    if (!valid.isValid) {
      showToast(valid.error || 'Invalid transfer amount');
      return;
    }
    const transferAmount = valid.sanitizedAmount;

    const fromWallet = data.wallets.find(w => w.id === fromId);
    const toWallet = data.wallets.find(w => w.id === toId);
    const fromCurr = fromWallet?.currency || data.settings.currencySymbol || '$';
    const toCurr = toWallet?.currency || data.settings.currencySymbol || '$';

    // Transfer Balance Guard: Check source wallet balance
    const fromBalance = LedgerEngine.getWalletTotals(data.transactions, fromId).balance;
    if (transferAmount + (fee > 0 ? fee : 0) > fromBalance) {
      showToast(`Notice: Transfer amount exceeds available balance in ${fromWallet?.name || 'wallet'}.`, 'info');
    }

    const dateTime = getDateTime(dateStr);

    let receivedAmount = transferAmount;
    if (fromCurr !== toCurr) {
      receivedAmount = await ExchangeRateService.convertAmount(transferAmount, fromCurr, toCurr);
    }

    const builtTxs = LedgerEngine.buildTransferTransactions({
      amount: transferAmount,
      receivedAmount,
      fromWalletId: fromId,
      toWalletId: toId,
      fromWalletName: fromWallet?.name || 'Wallet',
      toWalletName: toWallet?.name || 'Wallet',
      dateIso: dateTime,
      note: `${fromCurr !== toCurr ? `(Exchange: ${toCurr}${receivedAmount}) ` : ''}${note || ''}`.trim(),
      fee: fee > 0 ? fee : 0
    });

    AuditLogger.log(
      'TRANSFER',
      builtTxs[0].id,
      `Transferred ${fromCurr}${amount} to ${toWallet?.name} (${toCurr}${receivedAmount})${fee > 0 ? ` + fee ${fromCurr}${fee}` : ''}`,
      user?.id
    );
    updateData({ transactions: [...builtTxs, ...data.transactions] });
    setIsAddOpen(false);
  };

  const handleUndoDelete = () => {
    if (undoToast?.tx && data) {
      updateData({
        transactions: [undoToast.tx, ...data.transactions],
        deletedTransactions: (data.deletedTransactions || []).filter(t => t.id !== undoToast.tx.id)
      });
      AuditLogger.log('TX_RESTORE', undoToast.tx.id, `Restored deleted transaction ${undoToast.tx.category}`, user?.id);
      setUndoToast(null);
      Haptics.success();
    }
  };

  const openAddModal = (e?: React.MouseEvent, type: TransactionType = TransactionType.EXPENSE, quickData?: { category?: string, amount?: number, note?: string, eventId?: string }) => {
      if (e) {
          e.preventDefault();
          e.stopPropagation();
      }
      setEditingTx(null);
      setAddModalData({ type, ...quickData });
      setIsAddOpen(true);
  };

  const handleOpenEvents = (eventId?: string) => {
      setFocusedEventId(eventId || null);
      requestViewChange('events');
  };
  
  const openEditModal = (t: Transaction) => {
      setEditingTx(t);
      setIsAddOpen(true);
  };

  const requestViewChange = (newView: ViewState, subTab?: string) => {
      setIsMobileMoreOpen(false);
      if (newView === 'rabbai' && view !== 'rabbai') {
        // If user left conversation and is now tapping on AI, open in a new conversation
        if (activeRabbAiConv && activeRabbAiConv.messages.length > 0) {
          const newConvId = `conv_${Date.now()}`;
          const newConv: RabbAiConversation = {
            id: newConvId,
            title: 'New conversation',
            messages: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          const updated = [newConv, ...conversations];
          setConversations(updated);
          saveRabbAiConversations(updated);
          setActiveConvId(newConvId);
        }
      }
      if (isDirty) {
          setPendingView(newView);
          setIsUnsavedModalOpen(true);
      } else {
          setView(newView);
          if (subTab) setActiveSubTab(subTab);
          navigateTo(newView, subTab);
      }
  };

  const handleDiscardChanges = () => {
      if (pendingView) {
          setIsDirty(false);
          setView(pendingView);
          navigateTo(pendingView);
          setPendingView(null);
          setIsUnsavedModalOpen(false);
      }
  };

  if (view === 'privacy-policy') {
    return (
      <PrivacyPolicyView 
        onNavigate={requestViewChange}
        isAuthenticated={isAuthenticated}
      />
    );
  }

  if (view === 'security-policy') {
    return (
      <SecurityPolicyView 
        onNavigate={requestViewChange} 
      />
    );
  }

  if (view === 'terms-of-service') {
    return (
      <TermsOfServiceView 
        onNavigate={requestViewChange} 
      />
    );
  }

  if (view === 'contact') {
    return (
      <ContactView 
        onNavigate={requestViewChange} 
      />
    );
  }

  if (authLoading || !data) return <AppSkeleton />;
  
  if (!isAuthenticated) {
    return <AuthScreen onContinueAsGuest={continueAsGuest} />;
  }

    return (
        <div 
          style={view === 'rabbai' && visualViewportHeight ? { height: `${visualViewportHeight}px`, maxHeight: `${visualViewportHeight}px`, minHeight: `${visualViewportHeight}px` } : undefined}
          className="h-full h-[100dvh] min-h-[100dvh] max-h-[100dvh] w-full max-w-full bg-[var(--bg-page)] text-main font-sans selection:bg-primary/30 transition-colors duration-300 flex flex-col md:flex-row overflow-hidden overflow-x-hidden relative">
          {isDesktop && (
            <svg width={0} height={0} style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden>
              <defs>
                <filter id="glass-distortion" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
                  <feTurbulence type="fractalNoise" baseFrequency="0.001 0.001" numOctaves={2} seed={92} result="noise" />
                  <feGaussianBlur in="noise" stdDeviation={2} result="blurred" />
                  <feDisplacementMap in="SourceGraphic" in2="blurred" scale={30} xChannelSelector="R" yChannelSelector="G" />
                </filter>
              </defs>
            </svg>
          )}
      
      <OnboardingModal isOpen={!data.settings.hasOnboarded} onComplete={handleOnboardingComplete} />
      
      {isDesktop && (
        <Sidebar 
          isOpen={isSidebarOpen} 
          onClose={() => setIsSidebarOpen(false)} 
          data={data} 
          updateData={updateData} 
          onViewChange={requestViewChange} 
          isStatic={isDesktop} 
          currentView={view} 
          onLogout={signOut}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        />
      )}
      
      <div className="flex-1 min-w-0 min-h-0 w-full max-w-full flex flex-col overflow-hidden overflow-x-hidden h-full relative z-10">
        {/* Header - Mobile (Translucent Apple Chrome) */}
        {!isDesktop && (
          <header className={`flex-none pt-[calc(env(safe-area-inset-top,0px)+6px)] pb-2 px-3.5 z-40 select-none ${
            view === 'rabbai'
              ? 'bg-[var(--bg-page)] border-b border-transparent'
              : 'mobile-chrome-header'
          }`}>
            <div className="flex items-center justify-between gap-2 w-full max-w-2xl mx-auto min-h-[44px]">
              {view === 'rabbai' ? (
                <>
                  {/* Left: Back button + History dropdown */}
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onPointerDown={() => Haptics.light()}
                      onClick={() => {
                        requestViewChange('dashboard');
                      }}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer"
                      title="Back to Home"
                    >
                      <ChevronLeft size={19} strokeWidth={1.5} />
                    </button>
                    <div ref={rabbaiDropdownRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setIsRabbaiConvDropdownOpen(!isRabbaiConvDropdownOpen)}
                        className="flex items-center gap-1 text-[13px] font-medium text-[var(--text-primary)] min-h-[44px] px-2 rounded-[8px] active:scale-[0.98] active:bg-[var(--bg-surface-hover)] cursor-pointer transition-transform duration-100 ease-out"
                      >
                        <span className="truncate max-w-[170px]">{activeRabbAiConv?.title || 'New conversation'}</span>
                        <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0 stroke-[1.5px]" />
                      </button>

                      {/* Dropdown Popover (History Only) */}
                      {isRabbaiConvDropdownOpen && (
                        <div
                          className="absolute left-0 top-full mt-1.5 w-64 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-1.5 z-50 text-[13px] origin-top-left animate-in fade-in zoom-in-95 duration-100"
                        >
                          <div className="px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-muted)]">
                            Chat history
                          </div>

                          <div className="max-h-56 overflow-y-auto overscroll-contain space-y-0.5 no-scrollbar">
                            {conversations.map(c => {
                              const isActive = c.id === activeConvId;
                              return (
                                <div
                                  key={c.id}
                                  onClick={() => {
                                    setActiveConvId(c.id);
                                    setIsRabbaiConvDropdownOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] cursor-pointer transition-colors group ${
                                    isActive ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0 pr-2">
                                    <ClockCounterClockwise size={13} className="shrink-0 text-[var(--text-muted)]" />
                                    <span className="truncate">{c.title || 'Conversation'}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => requestDeleteRabbAiConversation(c.id, e)}
                                    className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-[var(--text-muted)] hover:text-[var(--status-error-fg)] p-1.5 rounded-[4px] transition-opacity cursor-pointer"
                                    title="Delete chat"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: NotePencil (new conversation) and ✕ (close) */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onPointerDown={() => Haptics.light()}
                      onClick={handleCreateNewRabbAiConversation}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer"
                      title="New conversation"
                    >
                      <NotePencil size={18} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onPointerDown={() => Haptics.light()}
                      onClick={() => requestViewChange('dashboard')}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer"
                      title="Close RabbAi"
                    >
                      <X size={18} strokeWidth={1.5} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Left: Wallet Switcher (Sidebar drawer removed on mobile in favor of bottom dock + More sheet) */}
                  <div className="flex items-center gap-1 min-w-0">
                    <button 
                      type="button"
                      onPointerDown={() => Haptics.light()}
                      onClick={() => {
                        setWalletSearchQuery('');
                        setIsWalletModalOpen(true);
                      }} 
                      className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)] hover:text-[var(--text-secondary)] active:scale-[0.97] active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer min-h-[44px] px-2 -ml-1 rounded-[8px]"
                      title="Switch wallet"
                    >
                      <WalletIcon size={16} strokeWidth={1.5} className="text-[var(--text-secondary)] shrink-0" />
                      <span className="truncate max-w-[160px]">
                        {data.wallets.find(w => w.id === data.currentWalletId)?.name || 'Wallet'}
                      </span>
                      <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0 stroke-[1.5px]" />
                    </button>
                  </div>

                  {/* Right: AI Icon and Search Icon */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    {Boolean(data.settings?.enableAiParsing) && (
                      <button 
                        type="button"
                        onPointerDown={() => Haptics.light()}
                        onClick={() => {
                          requestViewChange('rabbai');
                        }}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer"
                        title="Open RabbAi Assistant"
                      >
                        <AiStarIcon size={18} strokeWidth={1.5} />
                      </button>
                    )}

                    <button
                      type="button"
                      onPointerDown={() => Haptics.light()}
                      onClick={() => {
                        setIsCommandPaletteOpen(true);
                      }}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 active:bg-[var(--bg-surface-hover)] transition-transform duration-100 ease-out cursor-pointer"
                      title="Quick search (Ctrl+K)"
                    >
                      <Search size={18} strokeWidth={1.5} />
                    </button>
                  </div>
                </>
              )}
            </div>
          </header>
        )}

        {isDesktop && (
          <div className="flex-none h-[52px] bg-[var(--bg-page)]/80 backdrop-blur-sm border-b border-[var(--border-default)] flex items-center justify-between px-8 relative z-50">
            {view === 'rabbai' ? (
              <div className="flex items-center justify-between w-full">
                {/* Left: History dropdown */}
                <div ref={rabbaiDesktopDropdownRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setIsRabbaiConvDropdownOpen(!isRabbaiConvDropdownOpen)}
                    className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:text-white py-1 px-2 rounded-[6px] hover:bg-white/5 cursor-pointer"
                  >
                    <span className="truncate max-w-[280px]">{activeRabbAiConv?.title || 'New conversation'}</span>
                    <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0 stroke-[1.5px]" />
                  </button>

                  {/* Dropdown Popover (History Only) */}
                  {isRabbaiConvDropdownOpen && (
                    <div className="absolute left-0 top-full mt-1.5 w-64 bg-[#141418] border border-[var(--border-default)] rounded-[8px] shadow-2xl p-1.5 z-50 text-[12px] animate-in fade-in zoom-in-95 duration-100">
                      <div className="px-2 py-1 text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                        Chat History
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-0.5 no-scrollbar">
                        {conversations.map(c => {
                          const isActive = c.id === activeConvId;
                          return (
                            <div
                              key={c.id}
                              onClick={() => {
                                setActiveConvId(c.id);
                                setIsRabbaiConvDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[6px] cursor-pointer transition-colors group ${
                                isActive ? 'bg-white/10 text-white font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 pr-2">
                                <ClockCounterClockwise size={12} className="shrink-0 text-[var(--text-muted)]" />
                                <span className="truncate">{c.title || 'Conversation'}</span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => requestDeleteRabbAiConversation(c.id, e)}
                                className="opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-red-400 p-0.5 transition-opacity"
                                title="Delete chat"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* AI Provider Key Setup */}
                      <div className="pt-1 mt-1 border-t border-[var(--border-default)]">
                        <button
                          type="button"
                          onClick={() => {
                            const currentKey = localStorage.getItem('trackxpense_groq_api_key') || data.settings?.groqApiKey || '';
                            const key = window.prompt('Enter free Groq API Key (gsk_...) or Gemini Key (AIza...):', currentKey);
                            if (key !== null) {
                              const trimmed = key.trim();
                              if (trimmed.startsWith('AIza')) {
                                localStorage.setItem('trackxpense_gemini_api_key', trimmed);
                              } else if (trimmed) {
                                localStorage.setItem('trackxpense_groq_api_key', trimmed);
                              } else {
                                localStorage.removeItem('trackxpense_groq_api_key');
                                localStorage.removeItem('trackxpense_gemini_api_key');
                              }
                              updateData({ settings: { ...data.settings, groqApiKey: trimmed } });
                            }
                            setIsRabbaiConvDropdownOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 cursor-pointer transition-colors"
                        >
                          <Key size={13} strokeWidth={1.5} />
                          <span>AI Provider Key</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: + New Chat */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateNewRabbAiConversation}
                    className="h-[32px] px-2.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <NotePencil size={14} strokeWidth={1.5} />
                    <span>New conversation</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Left: Minimal Single-Line Page Title with Icon */}
                <div className="flex items-center gap-2 min-w-0 flex-1 pr-3">
                  {(() => {
                    const pageConfig: Record<string, { title: string; icon: React.ElementType }> = {
                      dashboard: { title: 'Overview', icon: LayoutGrid },
                      history: { title: 'Ledger', icon: Activity },
                      events: { title: 'Events', icon: Calendar },
                      debts: { title: 'Debts & Loans', icon: HandCoins },
                      analytics: { title: 'Analytics', icon: TrendingUp },
                      control: { title: 'Budgets & Categories', icon: Sliders },
                      provisions: { title: 'Upcoming Expenses', icon: Calendar },
                      subscriptions: { title: 'Subscriptions', icon: SpotifyIcon },
                      identity: { title: 'Settings', icon: UserCircle },
                    };
                    const current = pageConfig[view] || { title: 'Overview', icon: LayoutGrid };
                    const IconComp = current.icon;
                    return (
                      <>
                        <IconComp size={16} className="text-[var(--text-muted)] stroke-[1.5px] shrink-0" />
                        <h1 className="text-sm font-medium text-[var(--text-primary)] tracking-tight whitespace-nowrap truncate">
                          {current.title}
                        </h1>
                      </>
                    );
                  })()}
                </div>

                {/* Right: Compact Single-Line Utilities */}
                <div className="flex items-center gap-2 shrink-0">
                  {/* Current Wallet Selector Pill */}
                  <button 
                    onClick={() => {
                      setWalletSearchQuery('');
                      setIsWalletModalOpen(true);
                    }} 
                    className="flex items-center gap-1.5 bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] active:scale-95 transition-all h-[32px] px-2.5 rounded-[6px] border border-[var(--border-default)] hover:border-[var(--border-active)] group cursor-pointer whitespace-nowrap"
                    title="Switch wallet"
                  >
                    <WalletIcon size={14} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
                    <span className="text-xs font-medium text-[var(--text-primary)] max-w-[110px] lg:max-w-[160px] truncate">
                      {data.wallets.find(w => w.id === data.currentWalletId)?.name}
                    </span>
                    <ChevronDown size={13} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
                  </button>

                  <button 
                    onClick={() => openAddModal(undefined, TransactionType.EXPENSE)} 
                    className="btn btn--primary text-[12px] h-[32px] px-3 font-medium rounded-[6px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    title="Add Transaction"
                  >
                    <PlusCircle size={15} className="btn__icon shrink-0" />
                    <span>Add</span>
                    <span className="hidden lg:inline">Transaction</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
                {/* Main Content */}
        <main 
          ref={mainRef}
          className={`flex-1 min-w-0 min-h-0 w-full max-w-full ${
            view === 'rabbai'
              ? 'max-w-none p-0 m-0 flex flex-col overflow-hidden overflow-x-hidden h-full'
              : isDesktop 
                ? 'max-w-none px-4 lg:px-8 overflow-y-auto overflow-x-hidden pb-4 no-scrollbar' 
                : 'max-w-2xl mx-auto px-3.5 overflow-y-auto overflow-x-hidden overscroll-contain pt-2 sm:pt-3.5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] no-scrollbar'
          } relative`}
        >
          <ErrorBoundary>
          <Suspense fallback={<AppSkeleton />}>
          {isDesktop ? (
            view === 'rabbai' ? (
              <div className="w-full max-w-full h-full flex-1 flex flex-col min-h-0 overflow-hidden overflow-x-hidden max-w-none p-0 m-0 view-transition">
                 <RabbAiView
                    data={data}
                    updateData={updateData}
                    conversations={conversations}
                    activeConvId={activeConvId || conversations[0]?.id}
                    onUpdateConversations={(updated) => {
                      setConversations(updated);
                      saveRabbAiConversations(updated);
                    }}
                    onAddTransaction={handleAddTransaction}
                    onDeleteTransaction={handleDeleteTransactionById}
                    onAddWallet={(name, type, target, curr) => handleAddWallet(name, type, target, curr)}
                    onDeleteWallet={handleDeleteWallet}
                    onAddCategory={handleAiAddCategory}
                    onDeleteCategory={handleAiDeleteCategory}
                    onMergeCategory={handleAiMergeCategory}
                    initialQuery={rabbaiPendingQuery?.text}
                    initialImage={rabbaiPendingQuery?.image}
                    onClearInitialQuery={() => setRabbaiPendingQuery(null)}
                    onSelectConversation={setActiveConvId}
                    onClose={() => requestViewChange('dashboard')}
                    onOpenSettings={() => requestViewChange('identity')}
                    visualViewportHeight={visualViewportHeight}
                  />
              </div>
            ) : (
              <div className={`w-full max-w-5xl py-4 mx-auto ${view === 'identity' ? '' : 'view-transition'}`}>
                 {view === 'dashboard' && (
                    <DesktopDashboard 
                        data={data} 
                        setView={setView} 
                        updateData={updateData} 
                        formatMoney={formatMoney} 
                        onAddTransactionRequest={(t, q) => openAddModal(undefined, t, q)} 
                        onEditTransaction={openEditModal}
                        onDeleteTemplate={handleDeleteTemplate}
                        onAddTransaction={handleAddTransaction}
                        onOpenRabbAi={handleOpenRabbAiWithQuery}
                        onOpenEvents={handleOpenEvents}
                    />
                 )}
                 {view === 'history' && (
                    <HistoryView 
                        data={data} 
                        updateData={updateData} 
                        onRequestDelete={triggerDeleteConfirmation} 
                        formatMoney={formatMoney} 
                        onEditTransaction={openEditModal}
                        isDesktop={true}
                    />
                 )}
                 {view === 'events' && (
                    <EventsView
                        data={data}
                        updateData={updateData}
                        formatMoney={formatMoney}
                        onAddTransactionRequest={(t, q) => openAddModal(undefined, t, q)}
                        onEditTransaction={openEditModal}
                        initialEventId={focusedEventId}
                        onClearInitialEvent={() => setFocusedEventId(null)}
                    />
                 )}
                 {view === 'income' && (
                    <IncomeStreamsView
                        data={data}
                        updateData={updateData}
                        formatMoney={formatMoney}
                    />
                 )}
                 {view === 'goals' && (
                    <GoalsView
                        data={data}
                        updateData={updateData}
                        formatMoney={formatMoney}
                    />
                 )}
                  {view === 'debts' && (
                    <DebtView 
                        data={data} 
                        updateData={updateData} 
                        formatMoney={formatMoney} 
                        onSettleTransaction={handleAddTransaction}
                        onAddPayment={handleDebtPayment}
                        isDesktop={true}
                    />
                 )}
                 {view === 'analytics' && (
                    <AnalyticsView data={data} updateData={updateData} formatMoney={formatMoney} />
                 )}
                 {view === 'identity' && (
                    <DesktopIdentity 
                      data={data} 
                      updateData={updateData} 
                      formatMoney={formatMoney} 
                      onDirtyChange={setIsDirty} 
                      onLogout={signOut} 
                      initialTab={activeSubTab as any}
                      onTabChange={(tab) => {
                        setActiveSubTab(tab);
                        navigateTo('identity', tab);
                      }}
                    />
                 )}
                 {view === 'control' && (
                    <DesktopControl data={data} updateData={updateData} formatMoney={formatMoney} />
                 )}
                 {view === 'provisions' && (
                    <ProvisioningCenter data={data} updateData={updateData} formatMoney={formatMoney} />
                 )}
                 {view === 'subscriptions' && (
                    <SubscriptionManager data={data} updateData={updateData} formatMoney={formatMoney} />
                 )}
              </div>
            )
          ) : (
            <>
              {view === 'rabbai' && (
                <div className="w-full max-w-full h-full flex-1 flex flex-col min-h-0 overflow-hidden overflow-x-hidden p-0 m-0 max-w-none view-transition">
                  <RabbAiView
                    data={data}
                    updateData={updateData}
                    conversations={conversations}
                    activeConvId={activeConvId || conversations[0]?.id}
                    onUpdateConversations={(updated) => {
                      setConversations(updated);
                      saveRabbAiConversations(updated);
                    }}
                    onAddTransaction={handleAddTransaction}
                    onDeleteTransaction={handleDeleteTransactionById}
                    onAddWallet={(name, type, target, curr) => handleAddWallet(name, type, target, curr)}
                    onDeleteWallet={handleDeleteWallet}
                    onAddCategory={handleAiAddCategory}
                    onDeleteCategory={handleAiDeleteCategory}
                    onMergeCategory={handleAiMergeCategory}
                    initialQuery={rabbaiPendingQuery?.text}
                    initialImage={rabbaiPendingQuery?.image}
                    onClearInitialQuery={() => setRabbaiPendingQuery(null)}
                    onSelectConversation={setActiveConvId}
                    onClose={() => requestViewChange('dashboard')}
                    onOpenSettings={() => requestViewChange('identity')}
                    visualViewportHeight={visualViewportHeight}
                  />
                </div>
              )}

              {view === 'dashboard' && (
                <div className="w-full max-w-full view-transition">
                  <MobileDashboard
                    data={data}
                    setView={requestViewChange}
                    updateData={updateData}
                    formatMoney={formatMoney}
                    onAddTransactionRequest={(t, q) => openAddModal(undefined, t, q)}
                    onEditTransaction={openEditModal}
                    onDeleteTemplate={handleDeleteTemplate}
                    onAddTransaction={handleAddTransaction}
                    onOpenRabbAi={(q) => {
                      const newConvId = `conv_${Date.now()}`;
                      setActiveConvId(newConvId);
                      setRabbaiPendingQuery(q);
                      requestViewChange('rabbai');
                    }}
                    onOpenEvents={handleOpenEvents}
                  />
                </div>
              )}

              {view === 'history' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <HistoryView 
                          data={data} 
                          updateData={updateData}
                          onRequestDelete={triggerDeleteConfirmation} 
                          formatMoney={formatMoney} 
                          onEditTransaction={openEditModal}
                      />
                  </div>
                </div>
              )}

              {view === 'events' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                    <EventsView
                      data={data}
                      updateData={updateData}
                      formatMoney={formatMoney}
                      onAddTransactionRequest={(t, q) => openAddModal(undefined, t, q)}
                      onEditTransaction={openEditModal}
                      initialEventId={focusedEventId}
                      onClearInitialEvent={() => setFocusedEventId(null)}
                    />
                  </div>
                </div>
              )}
              {view === 'income' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                    <IncomeStreamsView
                      data={data}
                      updateData={updateData}
                      formatMoney={formatMoney}
                    />
                  </div>
                </div>
              )}
              {view === 'goals' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                    <GoalsView
                      data={data}
                      updateData={updateData}
                      formatMoney={formatMoney}
                    />
                  </div>
                </div>
              )}

              {view === 'debts' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                    <DebtView 
                        data={data} 
                        updateData={updateData} 
                        formatMoney={formatMoney} 
                        onSettleTransaction={handleAddTransaction} 
                        onAddPayment={handleDebtPayment}
                    />
                  </div>
                </div>
              )}

              {view === 'analytics' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <AnalyticsView data={data} updateData={updateData} formatMoney={formatMoney} />
                  </div>
                </div>
              )}

              {view === 'provisions' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <ProvisioningCenter data={data} updateData={updateData} formatMoney={formatMoney} />
                  </div>
                </div>
              )}

              {view === 'subscriptions' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <SubscriptionManager data={data} updateData={updateData} formatMoney={formatMoney} />
                  </div>
                </div>
              )}

              {view === 'identity' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <DesktopIdentity 
                        data={data} 
                        updateData={updateData} 
                        formatMoney={formatMoney} 
                        onDirtyChange={setIsDirty} 
                        onLogout={signOut} 
                        initialTab={activeSubTab as any}
                        onTabChange={(tab) => {
                          setActiveSubTab(tab);
                          navigateTo('identity', tab);
                        }}
                      />
                  </div>
                </div>
              )}

              {view === 'control' && (
                <div className="w-full max-w-full view-transition">
                  <div className="h-auto p-0 lg:p-4">
                      <DesktopControl data={data} updateData={updateData} formatMoney={formatMoney} />
                  </div>
                </div>
              )}
            </>
          )}
          </Suspense>
          </ErrorBoundary>
        </main>

        {/* Thumb-Zone Mobile Bottom Navigation (hidden in focused RabbAi chat & whenever the software keyboard is open) */}
        {!isDesktop && view !== 'rabbai' && !isMobileKeyboardOpen && (
          <MobileDock
            currentView={view}
            enableAi={Boolean(data.settings?.enableAiParsing)}
            isDrawerOpen={isMobileMoreOpen}
            onSelectView={(target) => {
              setIsMobileMoreOpen(false);
              requestViewChange(target);
            }}
            onAddTransaction={() => {
              setIsMobileMoreOpen(false);
              openAddModal(undefined, TransactionType.EXPENSE);
            }}
            onOpenDrawer={() => setIsMobileMoreOpen(prev => !prev)}
          />
        )}

        {!isDesktop && (
          <MobileMoreSheet
            isOpen={isMobileMoreOpen}
            currentView={view}
            data={data}
            onClose={() => setIsMobileMoreOpen(false)}
            onSelectView={(target, subTab) => requestViewChange(target, subTab)}
            onLogout={signOut}
          />
        )}
      </div>



      {/* Modals */}
      <AddTransactionModal 
        isOpen={isAddOpen} 
        onClose={() => { setIsAddOpen(false); setEditingTx(null); }} 
        data={data} 
        onAdd={handleAddTransaction} 
        onAddBatch={handleAddTransactionBatch}
        onEdit={handleEditTransaction}
        onTransfer={handleTransfer} 
        onAddDebt={handleAddDebt} 
        getDateTime={getDateTime} 
        initialData={addModalData}
        initialType={addModalData.type}
        initialCategory={addModalData.category}
        initialEventId={addModalData.eventId}
        editingTransaction={editingTx}
        lastUsedCategoryMap={data?.lastUsedCategoryMap || {}}
        onSaveTemplate={handleSaveTemplate}
        onCreateEvent={(ev) => {
          updateData({ events: [ev, ...(data.events || [])] });
        }}
      />
      
      <DeleteConfirmationModal 
        isOpen={deleteConfirmation.isOpen} 
        onClose={() => setDeleteConfirmation({ isOpen: false, id: null })} 
        itemDetails={deleteConfirmation.itemDetails}
        onConfirm={() => { 
            if (deleteConfirmation.id && data) { 
                const tx = data.transactions.find(t => t.id === deleteConfirmation.id);
                if (tx) {
                  AuditLogger.log('TX_DELETE', tx.id, `Deleted transaction ${tx.category} of ${tx.amount}`, user?.id);
                  setUndoToast({
                    tx,
                    expiresAt: Date.now() + 6000
                  });
                  const nextTrash = [
                    { ...tx, deletedAt: new Date().toISOString() },
                    ...(data.deletedTransactions || []).filter(d => d.id !== tx.id)
                  ].slice(0, 50);
                  updateData({
                    transactions: data.transactions.filter(t => t.id !== deleteConfirmation.id),
                    deletedTransactions: nextTrash
                  });
                } else {
                  updateData({ transactions: data.transactions.filter(t => t.id !== deleteConfirmation.id) });
                }
                setDeleteConfirmation({ isOpen: false, id: null }); 
                Haptics.light();
            }
        }} 
      />

      <DeleteConversationModal
        isOpen={deleteConvModal.isOpen}
        title={deleteConvModal.title}
        loggedCount={deleteConvModal.loggedCount}
        onClose={() => setDeleteConvModal(prev => ({ ...prev, isOpen: false }))}
        onDeleteChatOnly={() => handleConfirmDeleteConv(false)}
        onDeleteChatAndLogs={() => handleConfirmDeleteConv(true)}
      />

        {/* Wallet Dropdown Menu */}
        {isWalletModalOpen && (
          <div className="fixed inset-0 z-[5000] pointer-events-auto">
            {/* Transparent click-away backdrop: does NOT dim screen */}
            <div className="fixed inset-0 bg-transparent" onClick={() => setIsWalletModalOpen(false)} />
            
            {/* Popover anchored directly below wallet trigger: left on mobile, right on desktop */}
            <div className="absolute left-3 top-[calc(50px+env(safe-area-inset-top,0px))] md:left-auto md:right-8 lg:right-[260px] md:top-[52px] w-[calc(100vw-24px)] max-w-[270px] md:w-[260px] bg-[var(--bg-surface)] rounded-[10px] border border-[var(--border-default)] shadow-[0_16px_40px_rgba(0,0,0,0.65),0_2px_8px_rgba(0,0,0,0.4)] z-10 text-[var(--text-primary)] animate-in fade-in zoom-in-95 duration-150 p-1.5 space-y-1">

              {/* Top Search Input (single field, no nested inner box) */}
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none stroke-[1.5px]" />
                <input 
                  type="text" 
                  placeholder="Search wallets..." 
                  value={walletSearchQuery}
                  onChange={(e) => setWalletSearchQuery(e.target.value)}
                  className="w-full h-[32px] bg-[var(--field-bg)] border border-[var(--field-border)] focus:border-[var(--field-border-focus)] rounded-[6px] pl-8 pr-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all font-normal"
                  autoFocus
                />
              </div>

              {/* Wallet List (no divider lines) */}
              <div className="max-h-[220px] overflow-y-auto space-y-0.5 no-scrollbar py-0.5">
                {data.wallets
                  .filter(w => w.name.toLowerCase().includes(walletSearchQuery.toLowerCase()))
                  .map(w => {
                    const isSelected = w.id === data.currentWalletId;
                    return (
                      <button 
                        key={w.id} 
                        onClick={() => { 
                          Haptics.success();
                          updateData({ currentWalletId: w.id }); 
                          setIsWalletModalOpen(false); 
                        }} 
                        className={`w-full h-[32px] px-2.5 flex items-center justify-between rounded-[6px] text-[12px] transition-colors ${
                          isSelected 
                            ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium' 
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] font-normal'
                        }`}
                      >
                        <span className="truncate">{w.name}</span>
                        {isSelected && <Check size={13} className="text-[var(--text-primary)] shrink-0 stroke-[2px]" />}
                      </button>
                    );
                  })}
              </div>

              {/* Create Wallet Button (no top divider line) */}
              <button 
                onClick={() => {
                  setIsWalletModalOpen(false);
                  setCreateWalletStep(1);
                  setNewWalletName('');
                  setNewWalletCurrency(data.settings.currencySymbol || '$');
                  setNewWalletIsGoal(false);
                  setNewWalletIncludeInSpendable(true);
                  setNewWalletTarget(0);
                  setNewWalletColor('amber');
                  setIsCreateWalletModalOpen(true);
                }}
                className="w-full h-[30px] px-2.5 flex items-center gap-2 rounded-[6px] text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <Plus size={13} className="stroke-[1.5px]" />
                <span>Create Wallet</span>
              </button>
            </div>
          </div>
        )}

        {/* Create Wallet Modal (2-Step Flow, Bottom Sheet on Mobile) */}
        {isCreateWalletModalOpen && createPortal(
          <div className="fixed inset-0 z-[var(--z-modal,600)] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="fixed inset-0 bg-black/80 transition-opacity animate-in fade-in duration-150" onClick={() => setIsCreateWalletModalOpen(false)} />
            
            <div className="relative w-full max-w-[460px] bg-[var(--bg-surface)] rounded-t-[14px] rounded-b-none sm:rounded-[8px] px-5 sm:px-6 pt-3 sm:py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] max-h-[90dvh] overflow-y-auto border border-[var(--border-default)] shadow-2xl z-10 text-[var(--text-primary)] animate-in zoom-in-95 duration-150 space-y-4">
              <div className="sm:hidden w-9 h-1 rounded-full bg-[var(--border-active)] mx-auto" />
              {/* Modal Header */}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)] tracking-tight">Create a Wallet</h3>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                    {createWalletStep === 1 ? 'Step 1 of 2: Enter wallet name' : `Step 2 of 2: Configuration for "${newWalletName}"`}
                  </p>
                </div>
                <button 
                  onClick={() => setIsCreateWalletModalOpen(false)}
                  className="btn btn--outline btn--icon-sm shrink-0 cursor-pointer"
                >
                  <X size={15} strokeWidth={1.5} />
                </button>
              </div>

              {/* Step 1: Wallet Name Input & Callout Banner */}
              {createWalletStep === 1 ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 relative">
                      <label className="text-[13px] font-medium text-[var(--text-primary)]">Wallet name</label>
                      <div className="relative group cursor-pointer inline-flex items-center">
                        <Info size={14} className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors" />
                        <div className="absolute left-0 bottom-full mb-2 hidden group-hover:block w-[240px] px-3 py-2 rounded-[6px] bg-[#1a1a1e] border border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] shadow-xl z-50 pointer-events-none">
                          You can rename the Wallet at any time in settings
                        </div>
                      </div>
                    </div>
                    <input 
                      type="text" 
                      value={newWalletName}
                      onChange={(e) => setNewWalletName(e.target.value)}
                      placeholder="My Wallet" 
                      className="w-full h-[36px] px-3 rounded-[6px] bg-[var(--field-bg)] border border-[var(--border-default)] focus:border-[var(--accent)] outline-none text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/50 transition-colors"
                      autoFocus
                    />
                  </div>

                  {/* Info Callout Banner */}
                  <div className="p-3 rounded-[8px] bg-[var(--accent-bg-soft)] flex items-start gap-2.5 text-[12px] text-[#fdba74] leading-relaxed">
                    <div className="w-4 h-4 rounded-full bg-[var(--accent)] flex items-center justify-center text-white shrink-0 mt-0.5 font-medium text-[10px]">i</div>
                    <span>This Wallet will be created with default settings. You can customize currency, target goals, and color theme anytime.</span>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button 
                      type="button" 
                      onClick={() => setIsCreateWalletModalOpen(false)}
                      className="btn btn--outline h-[32px] px-3.5 text-[12px]"
                    >
                      Cancel
                    </button>
                    <button 
                      type="button" 
                      disabled={!newWalletName.trim()}
                      onClick={() => {
                        if (newWalletName.trim()) setCreateWalletStep(2);
                      }}
                      className="btn btn--primary h-[32px] px-4 text-[12px]"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              ) : (
                /* Step 2: Currency, Savings Goal & Theme Color (loads in same modal) */
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-medium text-[var(--text-primary)]">Wallet Currency</label>
                    <div className="tabs flex">
                      {['৳', '$', '€', '£'].map(curr => (
                        <button 
                          key={curr} 
                          type="button"
                          onClick={() => setNewWalletCurrency(curr)}
                          className={`tab flex-1 justify-center ${newWalletCurrency === curr ? 'is-active' : ''}`}
                        >
                          {curr}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2">
                      <input 
                        type="checkbox" 
                        id="modalIsGoal" 
                        checked={newWalletIsGoal}
                        onChange={(e) => setNewWalletIsGoal(e.target.checked)}
                        className="w-4 h-4 rounded border-[var(--border-default)] accent-[#F6821F] cursor-pointer"
                      />
                      <label htmlFor="modalIsGoal" className="text-[13px] font-medium text-[var(--text-primary)] cursor-pointer select-none">Savings Goal</label>
                    </div>
                    {!newWalletIsGoal && (
                      <div className="flex items-center justify-between pt-0.5">
                        <div>
                          <span className="text-[13px] font-medium text-[var(--text-primary)] block">Include in spendable pool</span>
                          <span className="text-[11px] text-[var(--text-muted)]">Turn off for dedicated savings accounts</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={newWalletIncludeInSpendable}
                          onClick={() => setNewWalletIncludeInSpendable(v => !v)}
                          className={`toggle-switch ${newWalletIncludeInSpendable ? 'is-active' : ''}`}
                        >
                          <div className="toggle-switch-thumb" />
                        </button>
                      </div>
                    )}
                    {newWalletIsGoal && (
                      <input 
                        type="number" 
                        value={newWalletTarget || ''}
                        onChange={(e) => setNewWalletTarget(parseFloat(e.target.value) || 0)}
                        placeholder="Target Amount..."
                        className="w-full h-[36px] px-3 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[12px] font-mono text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]/50"
                      />
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <label className="text-[13px] font-medium text-[var(--text-primary)]">Theme Color</label>
                    <div className="flex gap-3 py-1">
                      {[
                        { name: 'amber' as ThemeOption, color: '#F6821F' },
                        { name: 'emerald' as ThemeOption, color: '#30d158' },
                        { name: 'rose' as ThemeOption, color: '#ff453a' },
                        { name: 'blue' as ThemeOption, color: '#0a84ff' },
                        { name: 'indigo' as ThemeOption, color: '#5e5ce6' },
                      ].map(col => (
                        <button
                          key={col.name}
                          type="button"
                          onClick={() => setNewWalletColor(col.name)}
                          className={`w-6 h-6 rounded-full relative transition-all ${
                            newWalletColor === col.name 
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#141417] scale-110' 
                              : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: col.color }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button 
                      type="button" 
                      onClick={() => setCreateWalletStep(1)}
                      className="btn btn--outline h-[32px] px-3.5 text-[12px]"
                    >
                      Back
                    </button>
                    <button 
                      type="button" 
                      onClick={() => {
                        if (newWalletName.trim()) {
                          Haptics.success();
                          handleAddWallet(
                            newWalletName.trim(), 
                            newWalletIsGoal ? 'GOAL' : 'STANDARD', 
                            newWalletTarget, 
                            newWalletCurrency, 
                            newWalletColor,
                            newWalletIsGoal ? false : newWalletIncludeInSpendable
                          );
                          setIsCreateWalletModalOpen(false);
                        }
                      }}
                      className="btn btn--primary h-[32px] px-4 text-[12px]"
                    >
                      Finish & Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
      
      {isUnsavedModalOpen && <UnsavedChangesModal isOpen={isUnsavedModalOpen} onClose={() => setIsUnsavedModalOpen(false)} onConfirm={handleDiscardChanges} />}
      {undoToast && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] z-[var(--z-toast,700)] flex items-center gap-3.5 bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl px-4 py-2.5 rounded-[10px] animate-in fade-in slide-in-from-bottom-2 text-[13px] text-[var(--text-primary)]">
          <span className="text-[var(--text-secondary)] truncate">Transaction deleted</span>
          <button
            type="button"
            onPointerDown={() => Haptics.light()}
            onClick={handleUndoDelete}
            className="font-medium text-[var(--accent)] hover:underline active:opacity-75 cursor-pointer transition-opacity shrink-0 py-1 px-1"
          >
            Undo
          </button>
        </div>
      )}
      {notificationToast && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] z-[var(--z-toast,700)] flex items-center gap-2.5 bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-2xl px-4 py-2.5 rounded-[10px] animate-in fade-in slide-in-from-bottom-2 text-[13px] text-[var(--text-primary)]">
          {notificationToast.type === 'error' && <AlertCircle size={16} className="text-[var(--status-error-fg)] shrink-0" />}
          {notificationToast.type === 'info' && <Info size={16} className="text-[var(--accent)] shrink-0" />}
          {notificationToast.type === 'success' && <Check size={16} className="text-[var(--status-success-fg)] shrink-0" />}
          <span className="truncate">{notificationToast.message}</span>
        </div>
      )}
      {isStealthActive && <StealthOverlay />}
      {isLocked && data?.settings.vaultPasscode && (
        <VaultLock 
            storedHash={data.settings.vaultPasscode} 
            storedSalt={data.settings.vaultSalt}
            onUnlock={() => { setIsLocked(false); Haptics.success(); }} 
            onMigratePasscode={(newHash, newSalt) => {
              updateData({
                settings: {
                  ...data.settings,
                  vaultPasscode: newHash,
                  vaultSalt: newSalt
                }
              });
            }}
        />
      )}
      {data && (
        <CommandPalette
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          data={data}
          onViewChange={(v) => requestViewChange(v)}
          onQuickAdd={(type, quickData) => {
            const newTx: Transaction = {
              id: crypto.randomUUID(),
              amount: quickData.amount,
              type,
              category: quickData.category || 'Other',
              date: new Date().toISOString(),
              note: quickData.note || '',
              walletId: data.currentWalletId
            };
            updateData({ transactions: [newTx, ...data.transactions] });
            Haptics.success();
          }}
          onTogglePrivacy={() => {
            updateData({ settings: { ...data.settings, privacyMode: !data.settings.privacyMode } });
            Haptics.light();
          }}
          onSelectWallet={(walletId) => {
            updateData({ currentWalletId: walletId });
            Haptics.light();
          }}
          onOpenRabbAi={handleOpenRabbAiWithQuery}
        />
      )}
    </div>
  );
}
