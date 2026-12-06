
export enum TransactionType {
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
  TRANSFER = 'TRANSFER'
}

export enum Category {
  // Income specific
  LOAN = 'Loan',
  GIG = 'Gig',
  TUITION = 'Tuition',
  SALARY = 'Salary',
  
  // Expense specific
  BREAKFAST = 'Breakfast',
  LUNCH = 'Lunch',
  DINNER = 'Dinner',
  FOOD_DELIVERY = 'Food Delivery',
  FOODPANDA = 'Food Delivery',
  SNACKS = 'Snacks',
  LOAN_PAYMENT = 'Loan Payment',
  TRANSPORT = 'Transportation',
  SHOPPING = 'Shopping',
  BILLS = 'Bills & Utilities',
  ENTERTAINMENT = 'Entertainment',
  HEALTH = 'Health & Fitness',
  MFS_FEES = 'MFS Fees',
  UNACCOUNTED = 'Unaccounted',
  
  // System
  TRANSFER = 'Transfer',
  OTHER = 'Other'
}

export interface CategoryItem {
  id: string;
  name: string;
  type: TransactionType;
  color?: string;
  icon?: string;
  isSystem?: boolean;
  isEssential?: boolean;
}

export interface NetWorthSnapshot {
  date: string; // ISO date (YYYY-MM-DD)
  amount: number;
}

export interface TransactionTemplate {
  id: string;
  name: string;
  amount: number;
  type: TransactionType;
  category: string;
  note?: string;
  updated_at?: string;
}

export interface DebtPayment {
  id: string;
  amount: number;
  date: string;
  note?: string;
}

export interface Streak {
  current: number;
  max: number;
  lastUpdate: string; // ISO date
}

export interface RecurringRule {
  id: string;
  name: string;
  amount: number;
  type: TransactionType;
  category: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  nextDueDate: string; // ISO date
  walletId: string;
  note?: string;
  isActive: boolean;
  autoLog?: boolean; // When false (default for new rules), prompts one-tap confirmation instead of silent auto-post
  updated_at?: string;
}

export type IncomeStreamMode = 'calendar' | 'milestone' | 'project';

export interface ProjectStage {
  id: string;
  label: string;
  amount: number;
  isPaid: boolean;
  paidAt?: string;
  transactionId?: string;
}

export interface IncomeStream {
  id: string;
  name: string;
  mode: IncomeStreamMode;
  expectedAmount: number;
  walletId: string;
  category: string;
  isPaused: boolean;
  isArchived?: boolean;
  note?: string;
  // Calendar mode
  cadence?: 'WEEKLY' | 'MONTHLY';
  paydayOfMonth?: number;
  nextPayday?: string; // YYYY-MM-DD
  // Milestone (tuition class counter) mode
  targetCount?: number;
  completedCount?: number;
  classTimestamps?: string[];
  pendingAmount?: number;
  // Project (freelance) mode
  stages?: ProjectStage[];
  createdAt: string;
  updated_at?: string;
}

export interface GoalBucket {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string; // YYYY-MM-DD
  priority?: number; // Lower = higher priority (1 = top priority)
  linkedWalletId?: string; // Optional physical Savings wallet; when unset, reserves inside liquid spendable pool
  category?: string; // Default category when spending from bucket
  note?: string;
  isCompleted?: boolean;
  createdAt: string;
  updated_at?: string;
}

export type EventCategory =
  | 'Tour & Travel'
  | 'Date & Outing'
  | 'Friends & Hangout'
  | 'Family'
  | 'Celebration & Gifts'
  | 'Health & Medical'
  | 'Work & Project'
  | 'Other';

export const EVENT_CATEGORIES: EventCategory[] = [
  'Tour & Travel',
  'Date & Outing',
  'Friends & Hangout',
  'Family',
  'Celebration & Gifts',
  'Health & Medical',
  'Work & Project',
  'Other'
];

export interface BudgetEvent {
  id: string;
  name: string;
  category?: EventCategory | string;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  budget?: number;
  walletId?: string; // Optional linked GOAL or STANDARD wallet
  excludeFromBaseline: boolean; // When true, excluded from normal daily avg & runway
  isActive: boolean; // When true, new transactions auto-inherit this eventId
  note?: string;
  updated_at?: string;
}

export interface Transaction {
  id: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: string; // ISO string
  note?: string;
  walletId: string;
  toWalletId?: string;
  eventId?: string; // Optional Phase 1 Event / Day Mode context
  tags?: string[];
  isPrivate?: boolean; // New: Platinum Feature
  isSubscription?: boolean; // New: Platinum Feature
  isOutlier?: boolean; // Excluded from daily baseline & runway averages when true
  isRefund?: boolean; // Credits wallet and reduces category expense instead of inflating income
  refundOfTransactionId?: string;
  splitGroupId?: string; // Links split-source payments across multiple wallets
  transferFee?: number; // MFS / transfer fee metadata
  incomeStreamId?: string; // Links payouts or project expenses to an IncomeStream
  splits?: { category: string, amount: number, note?: string }[]; // New: Split Transactions
  updated_at?: string;
}

export type WalletType = 'STANDARD' | 'GOAL';

export interface Wallet {
  id: string;
  name: string;
  type: WalletType;
  targetAmount?: number;
  currency?: string; // New: Multi-currency support
  color?: ThemeOption;
  stealthMode?: boolean;
  includeInSpendable?: boolean; // Defaults true for STANDARD, false for GOAL
  updated_at?: string;
}

export interface Debt {
  id: string;
  person: string;
  amount: number;
  type: 'I_OWE' | 'OWES_ME';
  note?: string;
  dueDate?: string;
  isSettled: boolean;
  payments?: DebtPayment[]; // New: Partial payments
  updated_at?: string;
}

export type ThemeOption = 'indigo' | 'emerald' | 'rose' | 'amber' | 'blue' | 'orange';

export type MonthEndPolicy = 'reset' | 'rollover' | 'sweep';

export interface BudgetConfig {
  limit: number;
  period: 'DAILY' | 'MONTHLY';
  monthEndPolicy?: MonthEndPolicy;
  rolloverAmount?: number; // Carry-in allowance from previous month when policy === 'rollover'
  sweepTargetBucketId?: string; // Target GoalBucket when policy === 'sweep'
}

export interface UserSettings {
  theme: ThemeOption;
  darkMode: boolean;
  notificationsEnabled: boolean;
  expenseReminders: boolean; 
  debtReminders: boolean; 
  privacyMode: boolean;
  lastOpened: string;
  currencySymbol: string; 
  budgetLimits: Record<string, BudgetConfig>; // Category -> Config
  hasOnboarded: boolean; 
  
  // Platinum Polish Features
  vaultPasscode?: string;
  vaultSalt?: string;
  isVaultLocked?: boolean;
  stealthModeEnabled?: boolean;
  stealthHotkey?: string;
  hapticsEnabled?: boolean;
  groqApiKey?: string;
  enableAiParsing?: boolean;
  keepLastMessageOnTop?: boolean;

  // Phase 4: True Data Sovereignty
  localOnlyMode?: boolean;
  autoDailySnapshots?: boolean;
  customAiBaseUrl?: string;
  customAiModel?: string;
  customAiApiKey?: string;

  // Phase 3: Safe-to-Spend Fallback Horizon
  fallbackHorizonDate?: string; // YYYY-MM-DD (used when no active income payday is scheduled)

  // Phase 4: Month-End Pacing Automation
  lastMonthClosed?: string; // YYYY-MM

  // Phase 5: Backup Reminder
  lastBackupAt?: string; // ISO timestamp of last manual JSON / .txvault export
}

export interface UserProfile {
  name: string;
  monthlyGoal: number; // General spending limit
  dailyGoal: number; // Daily spending limit
  essentialDailyEstimate?: number; // Cold-start survival runway estimate
  lifestyleDailyEstimate?: number; // Cold-start lifestyle runway estimate
  isPremium?: boolean; // Revenue Phase
}

export interface Provision {
  id: string;
  name: string;
  amount: number;
  date: string;
  updated_at?: string;
}

export interface SyncStatus {
  isSyncing: boolean;
  lastSyncedAt: string | null;
  pendingCount: number;
  isOnline: boolean;
}

export interface AppData {
  wallets: Wallet[];
  transactions: Transaction[];
  debts: Debt[];
  categories: CategoryItem[];
  currentWalletId: string;
  settings: UserSettings;
  profile: UserProfile;
  provisions: Provision[]; // New: Platinum Feature
  lastUsedCategoryMap: Record<string, string>; // New: Platinum Feature
  balanceHistory: NetWorthSnapshot[]; // New: Historical net worth
  templates: TransactionTemplate[]; // New: Quick-add templates
  streaks: Record<string, Streak>; // New: Spending streaks
  recurringRules: RecurringRule[]; // New: Automated engine
  events: BudgetEvent[]; // Phase 1: Events & Day Mode contexts
  incomeStreams?: IncomeStream[]; // Phase 2: Calendar, Tuition Milestone, & Project income streams
  goalBuckets?: GoalBucket[]; // Phase 3: Virtual sinking-fund goal buckets
  deletedTransactions?: Array<Transaction & { deletedAt: string }>; // Phase 5: Persistent soft-delete undo bin
}

export type ViewState = 'rabbai' | 'dashboard' | 'history' | 'events' | 'income' | 'goals' | 'debts' | 'analytics' | 'identity' | 'control' | 'provisions' | 'subscriptions' | 'privacy-policy' | 'security-policy' | 'terms-of-service' | 'contact';

