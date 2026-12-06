import { AppData, TransactionType } from '../types';
import { CURRENCY_SYMBOLS, ExchangeRateService } from '../services/ExchangeRateService';

export interface ParsedQuickTransaction {
  amount: number;
  category: string;
  description: string;
  type: TransactionType;
  tags?: string[];
  eventId?: string;
  walletId?: string;
  walletName?: string;
  fxNote?: string;
}

export interface QuickLogParseResult {
  items: ParsedQuickTransaction[];
  tags: string[];
  matchedEventId?: string;
  matchedEventName?: string;
  totalAmount: number;
}

const QUESTION_OR_COMMAND_PREFIX =
  /^(?:what|how|why|when|where|who|can\s+i|could\s+i|should\s+i|would\s+i|is\s+my|are\s+my|do\s+i|did\s+i|tell\s+me|explain|show\s+me|list|check|calculate|audit|analyze|compare|set\s+(?:a\s+)?(?:budget|daily|monthly|currency)|limit\s+|remove\s+|delete\s+|clear\s+|create\s+(?:a\s+)?(?:goal\s+)?wallet|add\s+(?:a\s+)?(?:goal\s+)?wallet|new\s+wallet|switch\s+(?:to\s+)?wallet|transfer\s+|rename\s+|merge\s+|export\s+|help\b|\?|key\s+(?:gsk_|AIza)|gsk_|AIza|hi\b|hello\b|hey\b|shalom\b|shabbat\b|howdy\b)/i;

const NON_LOG_KEYWORDS =
  /\b(?:budget\s+limit|runway|burn\s+rate|net\s+worth|spending\s+breakdown|where\s+did\s+my\s+money|delete\s+transaction|remove\s+transaction|delete\s+entry|export\s+csv|delete\s+all\s+data)\b/i;

const INCOME_KEYWORDS =
  /\b(?:earned|earn|income|salary|paycheck|received|receive|deposit|deposited|freelance|bonus|refund|reimbursement|cashback|dividend|tuition\s+received|paid\s+me)\b/i;

const EXPLICIT_EXPENSE_KEYWORDS =
  /\b(?:spent|spend|paid|pay|bought|buy|cost|fee|fees|bill|bills)\b/i;

const KEYWORD_CATEGORY_MAP: Array<[RegExp, string]> = [
  [/\b(?:breakfast|paratha|eggs|oatmeal|pancake|pancakes|brunch|bagel)\b/i, 'Breakfast'],
  [/\b(?:lunch|sandwich|burger|biryani|wrap|salad|bento)\b/i, 'Lunch'],
  [/\b(?:dinner|supper|pizza|sushi|steak|pasta|ramen|restaurant|bistro|dine|dining|meal)\b/i, 'Dinner'],
  [/\b(?:foodpanda|ubereats|uber\s*eats|doordash|grubhub|deliveroo|pathao\s*food|delivery|takeout|takeaway)\b/i, 'Food Delivery'],
  [/\b(?:snack|snacks|tea|cha|coffee|latte|espresso|cappuccino|cafe|ice\s*cream|gelato|dessert|cake|pastry|donut|boba|bubble\s*tea|chips|popcorn|moglai|singara|samosa|fuchka|chocolate|drink|drinks|smoothie|juice)\b/i, 'Snacks'],
  [/\b(?:uber|lyft|pathao|taxi|cab|rickshaw|cng|bus|metro|subway|train|gas|fuel|petrol|diesel|parking|toll|tolls|fare|ride|rideshare|flight|commute|transit)\b/i, 'Transportation'],
  [/\b(?:netflix|spotify|hulu|disney|youtube|movie|movies|cinema|concert|game|games|gaming|bowling|arcade|bar|club|ticket|tickets|show|museum|event)\b/i, 'Entertainment'],
  [/\b(?:grocery|groceries|supermarket|mart|shirt|shoes|clothes|clothing|jacket|jeans|dress|book|books|amazon|gift|gifts|present|shopping|mall|electronics|hardware|supplies)\b/i, 'Shopping'],
  [/\b(?:rent|bill|bills|electric|electricity|water|wifi|wi-fi|internet|phone|mobile|recharge|utility|utilities|insurance|tax|taxes)\b/i, 'Bills & Utilities'],
  [/\b(?:doctor|dentist|medicine|meds|pharmacy|hospital|clinic|lab|gym|fitness|workout|protein|supplement|supplements|physio|massage|vet|haircut|salon|skincare|grooming)\b/i, 'Health & Fitness'],
  [/\b(?:tuition|tutoring)\b/i, 'Tuition'],
  [/\b(?:freelance|gig|contract|consulting|client)\b/i, 'Gig'],
  [/\b(?:salary|paycheck|wages)\b/i, 'Salary'],
  [/\b(?:food)\b/i, 'Lunch'],
  [/\b(?:donation|donated|charity|zakat|tzedakah)\b/i, 'Other']
];

function detectSegmentCurrency(text: string): string | null {
  if (!text) return null;
  if (/CA\$|C\$|(?:\d[km]?|\b)cad\b/i.test(text)) return 'CAD';
  if (/AU\$|A\$|(?:\d[km]?|\b)aud\b/i.test(text)) return 'AUD';
  if (/€|(?:\d[km]?|\b)(?:eur|euros?)\b/i.test(text)) return 'EUR';
  if (/£|(?:\d[km]?|\b)(?:gbp|pounds?|sterling)\b/i.test(text)) return 'GBP';
  if (/৳|(?:\d[km]?|\b)(?:bdt|taka|tk\.?)(?=\s|$|[^\w])|\btk\.?\s*\d/i.test(text)) return 'BDT';
  if (/₹|(?:\d[km]?|\b)(?:inr|rupees?)\b/i.test(text)) return 'INR';
  if (/¥|(?:\d[km]?|\b)(?:jpy|yen)\b/i.test(text)) return 'JPY';
  if (/\$|(?:\d[km]?|\b)(?:usd|dollars?|bucks?)\b/i.test(text)) return 'USD';
  return null;
}

function splitIntoSegments(text: string): string[] {
  // Primary split on comma, semicolon, newline, or " + "
  const primary = text
    .split(/(?:[,;\n]+|\s+\+\s+)/)
    .map(s => s.trim())
    .filter(Boolean);

  // Secondary split on " and " or " & " ONLY when both sides contain a number
  const result: string[] = [];
  for (const part of primary) {
    const subParts = part.split(/\s+(?:and|&)\s+/i);
    if (subParts.length > 1 && subParts.every(sp => /\d/.test(sp))) {
      result.push(...subParts.map(sp => sp.trim()).filter(Boolean));
    } else {
      result.push(part);
    }
  }
  return result;
}

function resolveCategory(
  segmentLower: string,
  description: string,
  isIncome: boolean,
  data: AppData
): string {
  // 1. Check user's auto-taxonomy map first
  const mapped = data.lastUsedCategoryMap?.[description.trim().toLowerCase()];
  if (mapped && mapped.toLowerCase() !== 'transfer') {
    return mapped;
  }

  // 2. Check exact match against user's configured categories (excluding Transfer)
  const matchingUserCat = (data.categories || []).find(c => {
    const name = c.name.trim();
    if (!name || name.toLowerCase() === 'transfer') return false;
    if (isIncome && c.type !== TransactionType.INCOME) return false;
    if (!isIncome && c.type !== TransactionType.EXPENSE) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(segmentLower);
  });
  if (matchingUserCat) {
    return matchingUserCat.name;
  }

  // 3. Special case for loan
  if (/\bloan\b/i.test(segmentLower)) {
    return isIncome ? 'Loan' : 'Loan Payment';
  }

  // 4. Canonical keyword match
  for (const [regex, catName] of KEYWORD_CATEGORY_MAP) {
    if (regex.test(segmentLower)) {
      return catName;
    }
  }

  return isIncome ? 'Gig' : 'Other';
}

/**
 * Infers the best matching category from a transaction note (returns null if no strong signal).
 */
export function inferCategoryFromNote(
  note: string,
  type: TransactionType,
  data: AppData
): string | null {
  const trimmed = (note || '').trim();
  if (trimmed.length < 2) return null;
  const isIncome = type === TransactionType.INCOME;
  const lower = trimmed.toLowerCase();

  // 1. Check user's auto-taxonomy map first
  const mapped = data.lastUsedCategoryMap?.[lower];
  if (mapped && mapped.toLowerCase() !== 'transfer') {
    return mapped;
  }

  // 2. Check configured categories
  const matchingUserCat = (data.categories || []).find(c => {
    const name = c.name.trim();
    if (!name || name.toLowerCase() === 'transfer') return false;
    if (isIncome && c.type !== TransactionType.INCOME) return false;
    if (!isIncome && c.type !== TransactionType.EXPENSE) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
  if (matchingUserCat) return matchingUserCat.name;

  // 3. Canonical keyword match
  for (const [regex, catName] of KEYWORD_CATEGORY_MAP) {
    if (regex.test(lower)) {
      if (isIncome && !['Gig', 'Salary', 'Tuition', 'Loan', 'Other'].includes(catName)) continue;
      return catName;
    }
  }
  return null;
}

/**
 * Deterministically parses single or multi-item natural language transaction logs
 * completely locally with zero network or LLM dependencies.
 *
 * Examples:
 * - "dinner 45"
 * - "dinner 45, uber 18, snacks 12"
 * - "date: dinner 45, uber 18, ice cream 12"
 * - "spent $18 on lunch and $5 on coffee #commute"
 * - "earned 500 freelance"
 */
export function parseQuickLogInput(rawText: string, data: AppData): QuickLogParseResult | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  // Never hijack questions, greetings, wallet mentions, or management commands
  if (trimmed.endsWith('?')) return null;
  if (trimmed.includes('@')) return null;
  if (QUESTION_OR_COMMAND_PREFIX.test(trimmed)) return null;
  if (NON_LOG_KEYWORDS.test(trimmed)) return null;

  // Must contain at least one digit to be a transaction log
  if (!/\d/.test(trimmed)) return null;

  const tags: string[] = [];
  let working = trimmed;

  // 1. Extract #hashtags anywhere in the input
  working = working.replace(/#([a-zA-Z0-9_-]+)/g, (_, tag: string) => {
    const normalized = tag.trim().toLowerCase();
    if (normalized && !tags.includes(normalized)) {
      tags.push(normalized);
    }
    return ' ';
  });

  // 2. Extract optional leading scenario prefix like "date: dinner 45, uber 18"
  const prefixMatch = working.match(/^([a-zA-Z][a-zA-Z\s&-]{1,28}):\s*(.+)$/);
  if (prefixMatch && !/\d/.test(prefixMatch[1])) {
    const prefixLabel = prefixMatch[1].trim().toLowerCase();
    if (prefixLabel && !['spent', 'expense', 'expenses', 'income', 'log', 'paid', 'bought'].includes(prefixLabel)) {
      if (!tags.includes(prefixLabel)) {
        tags.push(prefixLabel);
      }
    }
    working = prefixMatch[2].trim();
  }

  // 3. Match an event if any tag matches an event name/category, otherwise fall back to active Day Mode event
  const events = data.events || [];
  let matchedEvent = events.find(ev => {
    const evName = (ev.name || '').toLowerCase();
    const evCat = (ev.category || '').toLowerCase();
    return tags.some(t => (evName && (evName === t || evName.includes(t))) || (evCat && evCat.includes(t)));
  });
  if (!matchedEvent) {
    matchedEvent = events.find(ev => ev.isActive);
  }

  // 4. Split into segments and parse each item
  const segments = splitIntoSegments(working);
  if (segments.length === 0) return null;

  const activeWallet = (data.wallets || []).find(w => w.id === data.currentWalletId);
  const walletCurr = activeWallet?.currency || data.settings?.currencySymbol || '$';
  const walletCode = ExchangeRateService.normalizeCode(walletCurr);
  const walletSym = ExchangeRateService.normalizeSymbol(walletCurr);

  const items: ParsedQuickTransaction[] = [];

  const sortedWallets = [...(data.wallets || [])]
    .filter(w => w.name && w.name.trim().length >= 2)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  for (const seg of segments) {
    let segTrimmed = seg.trim();
    if (!segTrimmed) continue;

    // Detect explicit wallet mention (e.g. "350 foodpanda bkash" or "40 rickshaw cash")
    let matchedWalletId: string | undefined;
    let matchedWalletName: string | undefined;
    for (const w of sortedWallets) {
      const escapedW = w.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wRegex = new RegExp(`(?:^|\\s)(?:via\\s+|from\\s+|in\\s+)?${escapedW}(?=\\s|$)`, 'i');
      if (wRegex.test(segTrimmed)) {
        matchedWalletId = w.id;
        matchedWalletName = w.name;
        segTrimmed = segTrimmed.replace(wRegex, ' ').replace(/\s+/g, ' ').trim();
        break;
      }
    }

    // Match amount: optional +/- sign + optional currency prefix + number + optional k/m multiplier + optional attached currency suffix (e.g. "+18k", "500tk", "tk 250", "+৳500", "-120tk.")
    const amountMatch = segTrimmed.match(
      /(?:^|\s)([+-])?\s*(?:CA\$|AU\$|C\$|A\$|\$|€|£|৳|₹|¥|(?:tk\.?|bdt|taka|usd|eur|gbp|inr|jpy|cad|aud)(?=\s*\d))?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*([km])?(?:\s*(?:tk\.?|taka|bdt|usd|dollars?|bucks?|eur|euros?|gbp|pounds?|inr|rupees?|jpy|yen|cad|aud))?(?=\s|$|[^\w])/i
    );
    if (!amountMatch) {
      // If a multi-segment string has a pure-text non-amount segment, skip only if it's noise;
      // if it's the only segment, this isn't a quick-log.
      if (segments.length === 1) return null;
      continue;
    }

    const explicitSign = amountMatch[1]; // '+' | '-' | undefined
    const suffix = (amountMatch[3] || '').toLowerCase();
    const multiplier = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : 1;
    const rawAmount = parseFloat(amountMatch[2].replace(/,/g, '')) * multiplier;
    if (!isFinite(rawAmount) || rawAmount <= 0) continue;

    const segLower = segTrimmed.toLowerCase();
    const hasExplicitExpense = explicitSign === '-' || EXPLICIT_EXPENSE_KEYWORDS.test(segLower);
    const matchesConfiguredIncomeCat = !hasExplicitExpense && (data.categories || []).some(c => {
      if (c.type !== TransactionType.INCOME) return false;
      const name = c.name.trim();
      if (!name || name.toLowerCase() === 'transfer') return false;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(segLower);
    });
    const isIncome =
      explicitSign === '+'
        ? true
        : explicitSign === '-'
          ? false
          : INCOME_KEYWORDS.test(segLower) || matchesConfiguredIncomeCat;
    const type = isIncome ? TransactionType.INCOME : TransactionType.EXPENSE;

    // Clean description (strip +/- sign, prefix/suffix currencies, numbers, k/m shorthands, filler words)
    let desc = segTrimmed
      .replace(/(?:^|\s)[+-]?\s*(?:CA\$|AU\$|C\$|A\$|\$|€|£|৳|₹|¥|(?:tk\.?|bdt|taka|usd|eur|gbp|inr|jpy|cad|aud)(?=\s*\d))?\s*\d[\d,]*(?:\.\d{1,2})?\s*[km]?(?:\s*(?:tk\.?|taka|bdt|usd|dollars?|bucks?|eur|euros?|gbp|pounds?|inr|rupees?|jpy|yen|cad|aud))?(?=\s|$|[^\w])/gi, ' ')
      .replace(/\b(?:spent|spend|paid|cost|bought|got|had|for|on|at|to|earned|earn|received|receive|income|deposit|deposited|with|my|a|an|the)\b/gi, ' ')
      .replace(/[^\w\s&'-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!desc) {
      desc = isIncome ? 'Income' : 'Expense';
    } else {
      desc = desc.charAt(0).toUpperCase() + desc.slice(1);
    }

    const category = resolveCategory(segLower, desc, isIncome, data);

    // Handle explicit currency conversion if user specified a currency different from active wallet
    const sourceCode = detectSegmentCurrency(segTrimmed) || walletCode;
    let finalAmount = rawAmount;
    let fxNote: string | undefined;

    if (sourceCode !== walletCode) {
      const sourceSym = CURRENCY_SYMBOLS[sourceCode] || sourceCode;
      finalAmount = ExchangeRateService.convertAmountSync(rawAmount, sourceCode, walletCode);
      if (!desc.includes(sourceSym)) {
        desc = `${desc} (${sourceSym}${rawAmount})`;
      }
      fxNote = `${sourceSym}${rawAmount} → ${walletSym}${finalAmount.toFixed(2)}`;
    }

    items.push({
      amount: finalAmount,
      category,
      description: desc,
      type,
      tags: tags.length > 0 ? [...tags] : undefined,
      eventId: type === TransactionType.EXPENSE && matchedEvent ? matchedEvent.id : undefined,
      walletId: matchedWalletId,
      walletName: matchedWalletName,
      fxNote
    });
  }

  if (items.length === 0) return null;

  const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);

  return {
    items,
    tags,
    matchedEventId: matchedEvent?.id,
    matchedEventName: matchedEvent?.name,
    totalAmount
  };
}
