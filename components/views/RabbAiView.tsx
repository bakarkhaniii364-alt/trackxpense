import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { 
  ArrowUp, 
  Microphone, 
  Check, 
  Sparkle,
  X,
  Receipt,
  Paperclip,
  Sliders,
  Faders,
  Info,
  TrendUp,
  Hourglass,
  Calendar,
  CreditCard,
  FolderSimple,
  Copy,
  PencilSimple,
  ArrowCounterClockwise,
  Waveform,
  ArrowDown,
  ArrowsOutSimple,
  ArrowsInSimple
} from '@phosphor-icons/react';
import { SpotifyIcon } from '../shared/SpotifyIcon';
import { AiStarIcon } from '../shared/AiStarIcon';
import { CoinFlipLoader } from '../shared/CoinFlipLoader';
import { AppData, TransactionType, CategoryItem, WalletType } from '../../types';
import { 
  RabbAiConversation, 
  RabbAiMessage, 
  RabbAiAction, 
  safeUUID,
  sendRabbAiTextMessage, 
  sendRabbAiImageMessage 
} from '../../services/rabbAiService';
import { ExchangeRateService } from '../../services/ExchangeRateService';
import { syncEngine } from '../../services/SyncEngine';
import { GroqClient } from '../../services/groqClient';
import { MarkdownRenderer } from '../shared/MarkdownRenderer';
import { StreamedMarkdownRenderer } from '../shared/StreamedMarkdownRenderer';
import { Haptics } from '../../services/haptics';
import { getRabbAiGreeting } from '../../utils/greetings';
import { resolveTransactionTimestamp } from '../../utils/formatters';
import { saveAs } from 'file-saver';

interface RabbAiViewProps {
  data: AppData;
  updateData?: (d: Partial<AppData>) => void;
  conversations: RabbAiConversation[];
  activeConvId: string;
  onUpdateConversations: (updated: RabbAiConversation[]) => void;
  onAddTransaction: (t: any) => void;
  onDeleteTransaction: (id: string) => void;
  onAddWallet: (name: string, type: WalletType, target: number, currency?: string) => void;
  onDeleteWallet: (id: string) => void;
  onAddCategory: (cat: Omit<CategoryItem, 'id'>) => void;
  onDeleteCategory: (id: string) => void;
  onMergeCategory: (fromId: string, intoId: string) => void;
  initialQuery?: string;
  initialImage?: string;
  onClearInitialQuery?: () => void;
  onSelectConversation?: (id: string) => void;
  onClose?: () => void;
  onOpenSettings?: () => void;
  visualViewportHeight?: number | null;
}

export const RabbAiView: React.FC<RabbAiViewProps> = ({
  data,
  updateData,
  conversations,
  activeConvId,
  onUpdateConversations,
  onAddTransaction,
  onDeleteTransaction,
  onAddWallet,
  onDeleteWallet,
  onAddCategory,
  onDeleteCategory,
  onMergeCategory,
  initialQuery,
  initialImage,
  onClearInitialQuery,
  onSelectConversation,
  onClose,
  onOpenSettings,
  visualViewportHeight
}) => {
  const [inputText, setInputText] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [inputDates, setInputDates] = useState<Record<string, string>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editingCardMsgId, setEditingCardMsgId] = useState<string | null>(null);
  const [cardEditAmount, setCardEditAmount] = useState('');
  const [cardEditDesc, setCardEditDesc] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [isActivelyTyping, setIsActivelyTyping] = useState(false);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);
  const [dismissingIds, setDismissingIds] = useState<string[]>([]);
  const [composerHeight, setComposerHeight] = useState<number>(28);
  const [isComposerExpanded, setIsComposerExpanded] = useState<boolean>(false);
  const typingTimerRef = useRef<any>(null);

  const isTypingActive = (isFocused && inputText.trim().length > 0) || isActivelyTyping;
  const isMultiLine = composerHeight > 44 || inputText.includes('\n');
  const isTallCompose = composerHeight >= 110;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const lastUserMessageRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const interimTranscriptRef = useRef<string>('');

  // Mobile Visual Viewport: Use parent's visualViewportHeight if provided, else listen locally
  const [localViewportHeight, setLocalViewportHeight] = useState<number | null>(null);
  const effectiveViewportHeight = visualViewportHeight !== undefined ? visualViewportHeight : localViewportHeight;

  useEffect(() => {
    if (visualViewportHeight !== undefined) return;
    if (typeof window === 'undefined' || !window.visualViewport) return;

    const handleVisualViewportChange = () => {
      const vv = window.visualViewport;
      if (!vv) return;

      if (window.innerWidth < 768) {
        setLocalViewportHeight(vv.height);
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      } else {
        setLocalViewportHeight(null);
      }
    };

    window.visualViewport.addEventListener('resize', handleVisualViewportChange);
    window.visualViewport.addEventListener('scroll', handleVisualViewportChange);
    handleVisualViewportChange();

    return () => {
      window.visualViewport?.removeEventListener('resize', handleVisualViewportChange);
      window.visualViewport?.removeEventListener('scroll', handleVisualViewportChange);
    };
  }, [visualViewportHeight]);

  const isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  const isKeyboardOpen = isMobile && (
    isFocused || 
    (effectiveViewportHeight !== null && typeof window !== 'undefined' && effectiveViewportHeight < window.innerHeight - 80)
  );

  // Track message IDs that have already finished typewriter streaming to avoid re-streaming past messages
  const [streamedMessageIds, setStreamedMessageIds] = useState<Set<string>>(() => {
    const targetConv = conversations.find(c => c.id === activeConvId) || (conversations.length > 0 ? conversations[0] : null);
    return new Set(targetConv?.messages?.map(m => m.id) || []);
  });

  const activeAnchorTargetRef = useRef<string | null>(null);

  const handleStreamComplete = useCallback((msgId: string) => {
    setStreamedMessageIds(prev => {
      if (prev.has(msgId)) return prev;
      const next = new Set(prev);
      next.add(msgId);
      return next;
    });
    activeAnchorTargetRef.current = null;
    if (spacerRef.current) {
      spacerRef.current.style.height = '0px';
    }
  }, []);

  // User scroll state tracking
  const [showScrollLatest, setShowScrollLatest] = useState(false);
  const isUserReadingHistoryRef = useRef(false);
  const isUserHoldingScrollRef = useRef(false);
  const lastProgrammaticScrollAtRef = useRef(0);
  const scrolledUserMsgIdRef = useRef<string | null>(null);
  const lastScrollTopRef = useRef<number>(0);

  const activeConv = conversations.find(c => c.id === activeConvId) || (conversations.length > 0 ? conversations[0] : null);
  const messages = activeConv?.messages || [];

  // Mark existing messages as streamed when switching conversations
  useEffect(() => {
    if (activeConv?.messages) {
      setStreamedMessageIds(prev => {
        let changed = false;
        const next = new Set(prev);
        activeConv.messages.forEach(m => {
          if (!next.has(m.id)) {
            next.add(m.id);
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [activeConvId]);

  // Provide immediate fallback for queries forwarded from dashboard before state hooks settle
  const displayMessages = useMemo(() => {
    if (messages.length > 0) return messages;
    if (initialQuery || initialImage) {
      return [{
        id: 'initial_pending_msg',
        sender: 'user' as const,
        text: initialQuery || '',
        imageUrl: initialImage || undefined,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }];
    }
    return [];
  }, [messages, initialQuery, initialImage]);

  const hasMessages = displayMessages.length > 0;
  const isAnalyzing = isLoading || Boolean(initialQuery || initialImage);

  // Identify the most recent message sent by the user
  const lastUserMsgId = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      if (displayMessages[i].sender === 'user') {
        return displayMessages[i].id;
      }
    }
    return null;
  }, [displayMessages]);

  // Keep bottom spacer collapsed to 0 so the chat never scrolls into an empty void below the last message.
  const updateBottomSpacer = useCallback((_targetMsgId?: string) => {
    activeAnchorTargetRef.current = null;
    if (spacerRef.current) {
      spacerRef.current.style.height = '0px';
    }
  }, []);

  // Recalculate spacer whenever window resizes, messages change, or mobile keyboard toggles
  useEffect(() => {
    updateBottomSpacer();
    const handleResize = () => updateBottomSpacer();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [updateBottomSpacer, displayMessages, isLoading, isAnalyzing, effectiveViewportHeight]);

  // Scroll to bottom of conversation (used on new prompt dispatch)
  const scrollToLatestPrompt = useCallback((msgId?: string, behavior: ScrollBehavior = 'smooth'): boolean => {
    if (!chatContainerRef.current) return false;
    const container = chatContainerRef.current;
    const targetId = msgId || lastUserMsgId;
    if (!targetId) return false;

    lastProgrammaticScrollAtRef.current = performance.now();
    container.scrollTo({
      top: container.scrollHeight,
      behavior
    });

    scrolledUserMsgIdRef.current = targetId;
    return true;
  }, [lastUserMsgId]);

  // Guaranteed scroll dispatch: attempts immediately, then retries on RAF until element exists in DOM
  const dispatchTopAnchorScroll = useCallback((targetId: string, behavior: ScrollBehavior = 'smooth') => {
    isUserReadingHistoryRef.current = false;
    setShowScrollLatest(false);

    const tryScroll = (attemptsLeft: number) => {
      if (scrollToLatestPrompt(targetId, behavior) && attemptsLeft <= 8) return;
      if (attemptsLeft > 0) {
        requestAnimationFrame(() => {
          setTimeout(() => tryScroll(attemptsLeft - 1), 35);
        });
      }
    };

    tryScroll(6);
  }, [scrollToLatestPrompt]);

  const handleChatScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const currentScrollTop = el.scrollTop;
    const scrollDelta = currentScrollTop - lastScrollTopRef.current;
    lastScrollTopRef.current = currentScrollTop;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isProgrammatic = performance.now() - lastProgrammaticScrollAtRef.current < 100;

    if (!isProgrammatic) {
      if (scrollDelta < -4 || (isUserHoldingScrollRef.current && distanceFromBottom > 36)) {
        isUserReadingHistoryRef.current = true;
      } else if (distanceFromBottom <= 36) {
        isUserReadingHistoryRef.current = false;
      }
    }

    setShowScrollLatest(distanceFromBottom > 120);
  }, []);

  const handleStreamTick = useCallback(() => {
    if (isUserReadingHistoryRef.current || isUserHoldingScrollRef.current) return;
    const container = chatContainerRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom > 1) {
      lastProgrammaticScrollAtRef.current = performance.now();
      container.scrollTop = container.scrollHeight;
    }
  }, []);

  // Ensure pointerup anywhere on window releases hold state (e.g. releasing scrollbar drag)
  useEffect(() => {
    const releaseHold = () => {
      isUserHoldingScrollRef.current = false;
    };
    window.addEventListener('pointerup', releaseHold);
    window.addEventListener('touchend', releaseHold);
    return () => {
      window.removeEventListener('pointerup', releaseHold);
      window.removeEventListener('touchend', releaseHold);
    };
  }, []);

  // Streaming Auto-Follow: smoothly follows printed text to the bottom unless user holds or scrolls manually
  useEffect(() => {
    if (!chatContainerRef.current) return;
    const container = chatContainerRef.current;

    const activeStreamEl = container.querySelector<HTMLElement>('[data-is-streaming="true"]');
    if (!activeStreamEl) return;

    const followBottom = () => {
      if (isUserReadingHistoryRef.current || isUserHoldingScrollRef.current) return;
      const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distanceFromBottom > 2) {
        lastProgrammaticScrollAtRef.current = performance.now();
        container.scrollTop = container.scrollHeight;
      }
    };

    const resizeObserver = new ResizeObserver(followBottom);
    const mutationObserver = new MutationObserver(followBottom);

    resizeObserver.observe(activeStreamEl);
    mutationObserver.observe(activeStreamEl, {
      childList: true,
      subtree: true,
      characterData: true
    });

    // Follow immediately as streaming starts
    requestAnimationFrame(followBottom);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [isLoading, displayMessages, streamedMessageIds]);

  // Time, Shabbat & personality-based greeting
  const greeting = useMemo(() => getRabbAiGreeting(data.profile?.name), [data.profile?.name]);

  const formatChatTime = (ts: string) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return ts;
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return ts;
    }
  };

  // Adjust scroll when virtual keyboard opens or screen resizes (with debounce to wait for keyboard animation)
  useEffect(() => {
    if (effectiveViewportHeight && typeof window !== 'undefined' && window.innerWidth < 768) {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      const timer = setTimeout(() => {
        if (lastUserMsgId) {
          scrollToLatestPrompt(lastUserMsgId, 'smooth');
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [effectiveViewportHeight, lastUserMsgId, scrollToLatestPrompt]);

  const prevActiveConvIdRef = useRef<string | undefined>(undefined);

  // When switching conversations (or initial load), instantly position at the latest exchange with 'auto'
  useEffect(() => {
    if (prevActiveConvIdRef.current !== activeConvId) {
      prevActiveConvIdRef.current = activeConvId;
      if (lastUserMsgId) {
        scrolledUserMsgIdRef.current = lastUserMsgId;
        dispatchTopAnchorScroll(lastUserMsgId, 'auto');
      }
    }
  }, [activeConvId, lastUserMsgId, dispatchTopAnchorScroll]);

  // Auto-scroll whenever lastUserMsgId updates (e.g. newly dispatched prompt)
  useEffect(() => {
    if (!lastUserMsgId) return;

    if (scrolledUserMsgIdRef.current !== lastUserMsgId) {
      scrolledUserMsgIdRef.current = lastUserMsgId;
      dispatchTopAnchorScroll(lastUserMsgId, 'smooth');
    }
  }, [lastUserMsgId, dispatchTopAnchorScroll]);

  const lastDispatchedInitialRef = useRef<string | null>(null);

  // Auto-send query if forwarded from search box or dashboard compose box (instant dispatch in a fresh conversation)
  useEffect(() => {
    if (initialQuery || initialImage) {
      const key = `${initialQuery || ''}::${initialImage ? initialImage.slice(0, 48) : ''}`;
      if (lastDispatchedInitialRef.current === key) return;
      lastDispatchedInitialRef.current = key;
      const q = initialQuery || '';
      const img = initialImage || null;
      onClearInitialQuery?.();
      handleSend(q, img, []);
    } else {
      lastDispatchedInitialRef.current = null;
    }
  }, [initialQuery, initialImage]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    if (val.length > 6000) return;
    setInputText(val);

    // Trigger active typing state with debounce
    setIsActivelyTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      setIsActivelyTyping(false);
    }, 1200);

    // If user types @, show tag suggestions
    if (val.endsWith('@')) {
      setTagMenuOpen(true);
    } else if (tagMenuOpen && !val.includes('@')) {
      setTagMenuOpen(false);
    }

    const target = e.target;
    if (!val || val.length === 0) {
      target.style.height = '28px';
      setComposerHeight(28);
      setIsComposerExpanded(false);
    } else if (!isComposerExpanded) {
      target.style.height = '28px';
      if (target.scrollHeight > 38) {
        const nextH = Math.min(target.scrollHeight, 168);
        target.style.height = `${nextH}px`;
        setComposerHeight(nextH);
      } else {
        setComposerHeight(28);
      }
    }
  };

  const handleInsertTag = (tag: string) => {
    Haptics.light();
    setInputText(prev => prev.replace(/@\w*$/, `@${tag} `));
    setTagMenuOpen(false);
    textareaRef.current?.focus();
  };

  // Image Upload for Receipt
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Haptics.light();
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedImage(reader.result as string);
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Cleanup audio tracks and typing timer on unmount
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch {}
      }
    };
  }, []);

  const getSupportedAudioMimeType = (): string => {
    if (typeof MediaRecorder === 'undefined') return '';
    const types = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/aac',
      'audio/ogg;codecs=opus',
      'audio/wav'
    ];
    for (const t of types) {
      if (MediaRecorder.isTypeSupported(t)) return t;
    }
    return '';
  };

  const stopListening = async () => {
    Haptics.light();
    setIsListening(false);

    // 1. Stop Web Speech Recognition
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }

    // 2. Stop MediaStream tracks
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }

    // 3. Stop MediaRecorder and transcribe with Whisper if needed
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = async () => {
        const capturedSpeech = interimTranscriptRef.current.trim();
        // If live Web Speech already captured speech, we are done
        if (capturedSpeech.length > 0) {
          setInputText(capturedSpeech);
          return;
        }

        // If Web Speech failed or was unsupported (e.g. mobile Safari PWA / Firefox Android / Brave), transcribe with Groq Whisper
        if (audioChunksRef.current.length > 0) {
          const mime = getSupportedAudioMimeType() || 'audio/webm';
          const audioBlob = new Blob(audioChunksRef.current, { type: mime });
          if (audioBlob.size > 800) {
            setIsTranscribing(true);
            try {
              const whisperResult = await GroqClient.transcribeAudio(audioBlob, data.settings?.groqApiKey);
              if (whisperResult && whisperResult.trim()) {
                setInputText(whisperResult.trim());
              }
            } catch (err) {
              console.warn('Whisper transcription error:', err);
            } finally {
              setIsTranscribing(false);
            }
          }
        }
      };

      try {
        recorder.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
  };

  const startListening = async () => {
    Haptics.light();
    setSpeechError(null);
    interimTranscriptRef.current = '';
    audioChunksRef.current = [];

    const hasMediaDevices = typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!hasMediaDevices && !SpeechRecognition) {
      setSpeechError('Microphone input is not supported in this browser.');
      setTimeout(() => setSpeechError(null), 4000);
      return;
    }

    // 1. Initialize MediaRecorder (universal mobile browser recording)
    if (hasMediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        if (typeof MediaRecorder !== 'undefined') {
          const mimeType = getSupportedAudioMimeType();
          const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
              audioChunksRef.current.push(e.data);
            }
          };
          recorder.start(250);
          mediaRecorderRef.current = recorder;
        }
      } catch (err: any) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setSpeechError('Microphone permission denied. Please allow microphone access in your browser settings.');
          setTimeout(() => setSpeechError(null), 5000);
          return;
        }
        console.warn('Could not initialize MediaRecorder:', err);
      }
    }

    // 2. Concurrently run Web Speech API if supported for live text feedback
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onresult = (event: any) => {
          let transcript = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            transcript += event.results[i][0].transcript;
          }
          if (transcript) {
            interimTranscriptRef.current = transcript;
            setInputText(transcript);
          }
        };

        recognition.onerror = (event: any) => {
          console.warn('Web Speech error:', event.error);
          if (!mediaRecorderRef.current) {
            setIsListening(false);
            if (event.error === 'not-allowed') {
              setSpeechError('Microphone permission denied. Please check browser settings.');
            } else if (event.error !== 'no-speech') {
              setSpeechError(`Voice error: ${event.error}`);
            }
            setTimeout(() => setSpeechError(null), 4000);
          }
        };

        recognition.onend = () => {
          if (!mediaRecorderRef.current) {
            setIsListening(false);
          }
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch (e) {
        console.warn('Web Speech start error:', e);
      }
    }

    setIsListening(true);
  };

  const toggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const patchMessage = (msgId: string, patch: Partial<RabbAiMessage>) => {
    if (!activeConv) return;
    const updatedMsgs = activeConv.messages.map(m => m.id === msgId ? { ...m, ...patch } : m);
    const updatedConv = { ...activeConv, messages: updatedMsgs, updatedAt: new Date().toISOString() };
    onUpdateConversations(conversations.map(c => c.id === updatedConv.id ? updatedConv : c));
  };

  // Copy text to clipboard with fallback
  const handleCopyMessage = async (msgId: string, text: string) => {
    Haptics.light();
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 2000);
    } catch (err) {
      console.warn('Failed to copy text:', err);
    }
  };

  // Core message dispatching pipeline
  const executeSendMessage = async (
    userText: string,
    baseMessages: RabbAiMessage[],
    userImg?: string | null
  ) => {
    if (!userText.trim() && !userImg) return;
    if (isLoading) return;

    Haptics.light();

    let targetConv = conversations.find(c => c.id === activeConvId);
    if (!targetConv) {
      targetConv = {
        id: activeConvId || `conv_${Date.now()}`,
        title: userText.slice(0, 32) || 'New conversation',
        messages: [],
        updatedAt: new Date().toISOString()
      };
    }

    const userMsg: RabbAiMessage = {
      id: `msg_${Date.now()}`,
      sender: 'user',
      text: userText,
      imageUrl: userImg || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const updatedMessages = [...baseMessages, userMsg];
    const updatedConv: RabbAiConversation = {
      ...targetConv,
      title: baseMessages.length === 0 ? (userText.slice(0, 32) || 'New conversation') : targetConv.title,
      messages: updatedMessages,
      updatedAt: new Date().toISOString()
    };

    // Background GenAI Conversation Naming on first user prompt
    if (baseMessages.length === 0 && userText.trim()) {
      const targetConvId = updatedConv.id;
      const promptSnippet = userText.trim().slice(0, 240);
      GroqClient.complete({
        messages: [
          {
            role: 'system',
            content:
              'Generate a concise, natural 2 to 5 word title for this personal finance conversation. Return ONLY the plain title text — no quotes, no emojis, no trailing period.'
          },
          { role: 'user', content: promptSnippet }
        ],
        temperature: 0.3
      })
        .then(rawTitle => {
          if (!rawTitle) return;
          const cleanTitle = rawTitle
            .replace(/^["'`\s]+|["'`.\s]+$/g, '')
            .replace(/\s+/g, ' ')
            .slice(0, 42)
            .trim();
          if (!cleanTitle) return;
          const latest = conversationsRef.current.map(c =>
            c.id === targetConvId ? { ...c, title: cleanTitle } : c
          );
          conversationsRef.current = latest;
          onUpdateConversations(latest);
        })
        .catch(() => {});
    }

    const exists = conversations.some(c => c.id === updatedConv.id);
    const newConversations = exists 
      ? conversations.map(c => c.id === updatedConv.id ? updatedConv : c)
      : [updatedConv, ...conversations];

    onUpdateConversations(newConversations);
    if (!exists) {
      onSelectConversation?.(updatedConv.id);
    }
    setIsLoading(true);
    dispatchTopAnchorScroll(userMsg.id, 'smooth');

    try {
      let aiMsg: RabbAiMessage;
      if (userImg) {
        aiMsg = await sendRabbAiImageMessage(userImg, userText, data);
      } else {
        aiMsg = await sendRabbAiTextMessage(userText, updatedMessages, data);
      }

      const itemsToLog =
        aiMsg.extractedTransactions && aiMsg.extractedTransactions.length > 0
          ? aiMsg.extractedTransactions
          : aiMsg.extractedTransaction
            ? [aiMsg.extractedTransaction]
            : [];

      const walletId = data.currentWalletId || data.wallets?.[0]?.id || 'default';
      for (const ext of itemsToLog) {
        if (ext.isLogged && !ext.needsDate) {
          const txId = ext.loggedTransactionId || safeUUID();
          const newTx = {
            id: txId,
            amount: ext.amount,
            type: ext.type,
            category: ext.category,
            date: resolveTransactionTimestamp(ext.date),
            note: ext.description,
            walletId,
            ...(ext.eventId ? { eventId: ext.eventId } : {}),
            ...(ext.tags && ext.tags.length > 0 ? { tags: ext.tags } : {})
          };
          onAddTransaction(newTx);
          ext.loggedTransactionId = txId;
        }
      }
      if (aiMsg.extractedTransaction && itemsToLog[0]?.loggedTransactionId) {
        aiMsg.extractedTransaction.loggedTransactionId = itemsToLog[0].loggedTransactionId;
      }

      const finalMessages = [...updatedMessages, aiMsg];
      const finalConv = { ...updatedConv, messages: finalMessages, updatedAt: new Date().toISOString() };
      Haptics.light();
      onUpdateConversations(newConversations.map(c => c.id === finalConv.id ? finalConv : c));
    } catch {
      const errorMsg: RabbAiMessage = {
        id: `err_${Date.now()}`,
        sender: 'rabbai',
        text: 'Sorry, I encountered an error communicating with the assistant. Please try again.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      const finalConv = { ...updatedConv, messages: [...updatedMessages, errorMsg], updatedAt: new Date().toISOString() };
      onUpdateConversations(newConversations.map(c => c.id === finalConv.id ? finalConv : c));
    } finally {
      setIsLoading(false);
    }
  };

  // Send message from compose bar
  const handleSend = async (
    overrideText?: string, 
    overrideImage?: string | null,
    baseMessagesOverride?: RabbAiMessage[]
  ) => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }

    const userText = (overrideText !== undefined ? overrideText : inputText).trim();
    const userImg = overrideImage !== undefined ? overrideImage : selectedImage;

    if (!userText && !userImg) return;

    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    setIsActivelyTyping(false);
    setIsFocused(false);
    setInputText('');
    setSelectedImage(null);
    setTagMenuOpen(false);
    setComposerHeight(28);
    setIsComposerExpanded(false);
    isUserReadingHistoryRef.current = false;
    isUserHoldingScrollRef.current = false;
    if (textareaRef.current) {
      textareaRef.current.style.height = '28px';
    }

    const baseMsgs = baseMessagesOverride !== undefined ? baseMessagesOverride : (activeConv?.messages || []);
    await executeSendMessage(userText, baseMsgs, userImg);
  };

  // Save edit of an existing user message: rolls back any transactions from this turn and re-generates
  const handleSaveEdit = async (msgId: string) => {
    if (!editText.trim() || !activeConv) return;
    const msgIndex = activeConv.messages.findIndex(m => m.id === msgId);
    if (msgIndex === -1) return;

    // Roll back any transactions that were logged by messages from msgIndex onward
    const subsequentMessages = activeConv.messages.slice(msgIndex);
    const idsToDelete = Array.from(new Set(
      subsequentMessages.flatMap(m => [
        ...(m.extractedTransaction?.loggedTransactionId ? [m.extractedTransaction.loggedTransactionId] : []),
        ...(m.extractedTransactions || []).map(tx => tx.loggedTransactionId).filter((id): id is string => Boolean(id))
      ])
    ));

    if (idsToDelete.length > 0) {
      if (updateData && idsToDelete.length > 1) {
        const idSet = new Set(idsToDelete);
        updateData({ transactions: (data.transactions || []).filter(t => !idSet.has(t.id)) });
      } else {
        idsToDelete.forEach(id => onDeleteTransaction(id));
      }
    }

    const priorMessages = activeConv.messages.slice(0, msgIndex);
    const textToSubmit = editText.trim();
    setEditingMsgId(null);
    setEditText('');

    await executeSendMessage(textToSubmit, priorMessages);
  };

  // Retry / Regenerate assistant response: finds the triggering user prompt and re-executes
  const handleRetry = async (assistantMsgId: string) => {
    if (!activeConv || isLoading) return;
    const msgIndex = activeConv.messages.findIndex(m => m.id === assistantMsgId);
    if (msgIndex === -1) return;

    // Roll back any transaction logged by this assistant message before retrying
    const assistantMsg = activeConv.messages[msgIndex];
    if (assistantMsg?.extractedTransaction?.loggedTransactionId) {
      onDeleteTransaction(assistantMsg.extractedTransaction.loggedTransactionId);
    }

    let userMsg: RabbAiMessage | null = null;
    let priorMessages: RabbAiMessage[] = [];
    for (let i = msgIndex - 1; i >= 0; i--) {
      if (activeConv.messages[i].sender === 'user') {
        userMsg = activeConv.messages[i];
        priorMessages = activeConv.messages.slice(0, i);
        break;
      }
    }

    if (!userMsg) return;

    await executeSendMessage(userMsg.text, priorMessages, userMsg.imageUrl);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setIsActivelyTyping(false);
      handleSend();
      return;
    }

    if (e.key !== 'Escape' && e.key !== 'Tab') {
      setIsActivelyTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        setIsActivelyTyping(false);
      }, 1200);
    }
  };

  const handleUndoLog = (msgId: string, ext: NonNullable<RabbAiMessage['extractedTransaction']>) => {
    Haptics.light();
    if (ext.loggedTransactionId) {
      onDeleteTransaction(ext.loggedTransactionId);
    }
    patchMessage(msgId, {
      extractedTransaction: { ...ext, isLogged: false }
    });
  };

  const handleReLog = (msgId: string, ext: NonNullable<RabbAiMessage['extractedTransaction']>) => {
    Haptics.light();
    const txId = safeUUID();
    const newTx = {
      id: txId,
      amount: ext.amount,
      type: ext.type,
      category: ext.category,
      date: new Date().toISOString(),
      note: ext.description,
      walletId: data.currentWalletId || data.wallets?.[0]?.id || 'default'
    };
    onAddTransaction(newTx);
    patchMessage(msgId, {
      extractedTransaction: { ...ext, loggedTransactionId: txId, isLogged: true }
    });
  };

  const handleConfirmWithDate = (
    msgId: string, 
    ext: NonNullable<RabbAiMessage['extractedTransaction']>,
    chosenDate: string
  ) => {
    Haptics.success();
    const txId = ext.loggedTransactionId || safeUUID();
    const newTx = {
      id: txId,
      amount: ext.amount,
      type: ext.type,
      category: ext.category,
      date: resolveTransactionTimestamp(chosenDate),
      note: ext.description,
      walletId: data.currentWalletId || data.wallets?.[0]?.id || 'default'
    };
    onAddTransaction(newTx);
    patchMessage(msgId, {
      extractedTransaction: { ...ext, loggedTransactionId: txId, date: chosenDate, needsDate: false, isLogged: true }
    });
  };

  const handleSaveCardEdit = (msgId: string, ext: NonNullable<RabbAiMessage['extractedTransaction']>) => {
    const newAmount = parseFloat(cardEditAmount);
    if (!Number.isFinite(newAmount) || newAmount <= 0) return;
    const newDesc = cardEditDesc.trim() || ext.description;
    Haptics.light();

    const nowIso = new Date().toISOString();
    if (ext.loggedTransactionId && updateData) {
      updateData({
        transactions: (data.transactions || []).map(t =>
          t.id === ext.loggedTransactionId
            ? { ...t, amount: newAmount, note: newDesc, updated_at: nowIso }
            : t
        )
      });
    } else if (ext.loggedTransactionId) {
      onDeleteTransaction(ext.loggedTransactionId);
      onAddTransaction({
        id: ext.loggedTransactionId,
        amount: newAmount,
        type: ext.type,
        category: ext.category,
        date: resolveTransactionTimestamp(ext.date),
        note: newDesc,
        walletId: data.currentWalletId || data.wallets?.[0]?.id || 'default'
      });
    }

    patchMessage(msgId, {
      extractedTransaction: {
        ...ext,
        amount: newAmount,
        description: newDesc
      }
    });
    setEditingCardMsgId(null);
  };

  const formatActionSummary = (action: RabbAiAction): string => {
    const curr = data.settings?.currencySymbol || '$';
    switch (action.type) {
      case 'SET_BUDGET':
        return `Set ${action.payload.period || 'MONTHLY'} budget for ${action.payload.category} → ${curr}${action.payload.limit}`;
      case 'REMOVE_BUDGET':
        return `Remove budget limit for ${action.payload.category}`;
      case 'SET_DAILY_LIMIT':
        return action.payload.limit > 0
          ? `Set daily spending limit → ${curr}${action.payload.limit}`
          : 'Remove daily spending limit';
      case 'SET_MONTHLY_LIMIT':
        return action.payload.limit > 0
          ? `Set monthly spending goal → ${curr}${action.payload.limit}`
          : 'Remove monthly spending goal';
      case 'ADD_WALLET':
        return `Create ${action.payload.walletType === 'GOAL' ? 'goal ' : ''}wallet "${action.payload.name}" (${action.payload.currency})${action.payload.targetAmount ? ` · target ${action.payload.currency}${action.payload.targetAmount}` : ''}`;
      case 'UPDATE_WALLET': {
        const parts: string[] = [];
        if (action.payload.newName) parts.push(`rename to "${action.payload.newName}"`);
        if (action.payload.currency) parts.push(`currency ${action.payload.currency}`);
        if (action.payload.targetAmount !== undefined) parts.push(`target ${curr}${action.payload.targetAmount}`);
        if (action.payload.walletType) parts.push(`type ${action.payload.walletType}`);
        return `Update wallet "${action.payload.name}"${parts.length ? ` (${parts.join(', ')})` : ''}`;
      }
      case 'SWITCH_WALLET':
        return `Switch active wallet → ${action.payload.name}`;
      case 'TRANSFER_WALLET':
        return `Transfer ${curr}${action.payload.amount} from ${action.payload.from} → ${action.payload.to}`;
      case 'DELETE_WALLET':
        return `Delete wallet "${action.payload.name}"`;
      case 'SET_CURRENCY':
        return `Set default currency → ${action.payload.currency}`;
      case 'UPDATE_PROFILE':
        return `Update display name → ${action.payload.name || 'User'}`;
      case 'ADD_DEBT':
        return `${action.payload.debtType === 'OWES_ME' ? `${action.payload.person} owes you` : `You owe ${action.payload.person}`} ${curr}${action.payload.amount}`;
      case 'SETTLE_DEBT':
        return action.payload.amount
          ? `Record ${curr}${action.payload.amount} payment with ${action.payload.person}`
          : `Mark debt with ${action.payload.person} as settled`;
      case 'ADD_RECURRING':
        return `Add ${action.payload.frequency || 'MONTHLY'} ${action.payload.transactionType === 'INCOME' ? 'income' : 'bill'}: ${action.payload.name} (${curr}${action.payload.amount})`;
      case 'ADD_PROVISION':
        return `Add upcoming bill: ${action.payload.name} (${curr}${action.payload.amount} on ${action.payload.date})`;
      case 'ADD_CATEGORY':
        return `Add ${action.payload.categoryType} category: ${action.payload.name}`;
      case 'DELETE_CATEGORY':
        return `Delete category: ${action.payload.name}`;
      case 'MERGE_CATEGORY':
        return `Merge "${action.payload.from}" into "${action.payload.into}"`;
      case 'DELETE_TRANSACTION':
        return `Delete transaction: ${action.payload.description || 'Item'}${action.payload.amount !== undefined ? ` (${curr}${action.payload.amount})` : ''}`;
      case 'EXPORT_CSV':
        return 'Export ledger to CSV';
      case 'DELETE_ALL_DATA':
        return 'Delete all ledger data';
      default:
        return 'Execute action';
    }
  };

  const handleExecuteAction = async (msgId: string, action: RabbAiAction) => {
    Haptics.light();
    const nowIso = new Date().toISOString();
    switch (action.type) {
      case 'ADD_CATEGORY':
        onAddCategory({
          name: action.payload.name,
          type: action.payload.categoryType === 'INCOME' ? TransactionType.INCOME : TransactionType.EXPENSE,
          color: '#F6821F'
        });
        break;
      case 'DELETE_CATEGORY': {
        const cat = data.categories.find(c => c.name.toLowerCase() === action.payload.name.toLowerCase());
        if (cat) onDeleteCategory(cat.id);
        break;
      }
      case 'ADD_WALLET':
        onAddWallet(
          action.payload.name,
          action.payload.walletType === 'GOAL' ? 'GOAL' : 'STANDARD',
          action.payload.targetAmount || 0,
          action.payload.currency
        );
        break;
      case 'UPDATE_WALLET': {
        if (updateData) {
          const updatedWallets = data.wallets.map(w => {
            if (w.name.toLowerCase() !== action.payload.name.toLowerCase()) return w;
            return {
              ...w,
              name: action.payload.newName?.trim() || w.name,
              currency: action.payload.currency || w.currency,
              type: action.payload.walletType || w.type,
              targetAmount: action.payload.targetAmount !== undefined ? action.payload.targetAmount : w.targetAmount,
              stealthMode: action.payload.stealthMode !== undefined ? action.payload.stealthMode : w.stealthMode,
              updated_at: nowIso
            };
          });
          updateData({ wallets: updatedWallets });
        }
        break;
      }
      case 'SWITCH_WALLET': {
        if (updateData) {
          const target = data.wallets.find(w => w.name.toLowerCase() === action.payload.name.toLowerCase());
          if (target) updateData({ currentWalletId: target.id });
        }
        break;
      }
      case 'TRANSFER_WALLET': {
        if (updateData) {
          const fromW = data.wallets.find(w => w.name.toLowerCase() === action.payload.from.toLowerCase());
          const toW = data.wallets.find(w => w.name.toLowerCase() === action.payload.to.toLowerCase());
          if (fromW && toW && fromW.id !== toW.id) {
            const outTx = {
              id: safeUUID(),
              amount: action.payload.amount,
              type: TransactionType.EXPENSE,
              category: 'Transfer',
              date: nowIso,
              note: action.payload.note || `Transfer to ${toW.name}`,
              walletId: fromW.id,
              updated_at: nowIso
            };
            const inTx = {
              id: safeUUID(),
              amount: action.payload.amount,
              type: TransactionType.INCOME,
              category: 'Transfer',
              date: nowIso,
              note: action.payload.note || `Transfer from ${fromW.name}`,
              walletId: toW.id,
              updated_at: nowIso
            };
            updateData({ transactions: [inTx, outTx, ...data.transactions] });
          }
        }
        break;
      }
      case 'DELETE_WALLET': {
        const w = data.wallets.find(x => x.name.toLowerCase() === action.payload.name.toLowerCase());
        if (w) onDeleteWallet(w.id);
        break;
      }
      case 'MERGE_CATEGORY': {
        const fromCat = data.categories.find(c => c.name.toLowerCase() === action.payload.from.toLowerCase());
        const intoCat = data.categories.find(c => c.name.toLowerCase() === action.payload.into.toLowerCase());
        if (fromCat && intoCat) onMergeCategory(fromCat.id, intoCat.id);
        break;
      }
      case 'SET_BUDGET': {
        if (updateData) {
          const currentLimits = data.settings?.budgetLimits || {};
          const newLimits = {
            ...currentLimits,
            [action.payload.category]: {
              limit: action.payload.limit,
              period: action.payload.period || 'MONTHLY'
            }
          };
          updateData({
            settings: {
              ...data.settings,
              budgetLimits: newLimits
            }
          });
        }
        break;
      }
      case 'REMOVE_BUDGET': {
        if (updateData) {
          const currentLimits = { ...(data.settings?.budgetLimits || {}) };
          const matchingKey = Object.keys(currentLimits).find(
            k => k.toLowerCase() === action.payload.category.toLowerCase()
          );
          if (matchingKey) {
            delete currentLimits[matchingKey];
            updateData({
              settings: {
                ...data.settings,
                budgetLimits: currentLimits
              }
            });
          }
        }
        break;
      }
      case 'SET_DAILY_LIMIT': {
        if (updateData) {
          updateData({
            profile: {
              ...data.profile,
              dailyGoal: action.payload.limit
            }
          });
        }
        break;
      }
      case 'SET_MONTHLY_LIMIT': {
        if (updateData) {
          updateData({
            profile: {
              ...data.profile,
              monthlyGoal: action.payload.limit
            }
          });
        }
        break;
      }
      case 'SET_CURRENCY': {
        if (updateData) {
          const { updates } = await ExchangeRateService.convertAppDataCurrency(data, action.payload.currency, true);
          updateData(updates);
          await syncEngine.flush();
        }
        break;
      }
      case 'UPDATE_PROFILE': {
        if (updateData && action.payload.name) {
          updateData({
            profile: {
              ...data.profile,
              name: action.payload.name.trim()
            }
          });
        }
        break;
      }
      case 'ADD_DEBT': {
        if (updateData) {
          const newDebt = {
            id: `debt_${safeUUID()}`,
            person: action.payload.person,
            amount: action.payload.amount,
            type: action.payload.debtType,
            note: action.payload.note,
            dueDate: action.payload.dueDate,
            isSettled: false,
            payments: [],
            updated_at: nowIso
          };
          updateData({ debts: [newDebt, ...(data.debts || [])] });
        }
        break;
      }
      case 'SETTLE_DEBT': {
        if (updateData) {
          const updatedDebts = (data.debts || []).map(d => {
            if (d.isSettled || d.person.toLowerCase() !== action.payload.person.toLowerCase()) return d;
            const paidSoFar = (d.payments || []).reduce((s, p) => s + p.amount, 0);
            const remaining = Math.max(0, d.amount - paidSoFar);
            const payAmt = action.payload.amount !== undefined ? action.payload.amount : remaining;
            const newPayments = [
              ...(d.payments || []),
              { id: `dp_${safeUUID()}`, amount: payAmt, date: nowIso }
            ];
            const isNowSettled = paidSoFar + payAmt >= d.amount - 0.01;
            return {
              ...d,
              payments: newPayments,
              isSettled: isNowSettled,
              updated_at: nowIso
            };
          });
          updateData({ debts: updatedDebts });
        }
        break;
      }
      case 'ADD_RECURRING': {
        if (updateData) {
          const newRule = {
            id: `rec_${safeUUID()}`,
            name: action.payload.name,
            amount: action.payload.amount,
            type: action.payload.transactionType === 'INCOME' ? TransactionType.INCOME : TransactionType.EXPENSE,
            category: action.payload.category || 'Bills & Utilities',
            frequency: action.payload.frequency || 'MONTHLY',
            nextDueDate: nowIso.split('T')[0],
            walletId: data.currentWalletId,
            isActive: true,
            updated_at: nowIso
          };
          updateData({ recurringRules: [newRule, ...(data.recurringRules || [])] });
        }
        break;
      }
      case 'ADD_PROVISION': {
        if (updateData) {
          const newProv = {
            id: `prov_${safeUUID()}`,
            name: action.payload.name,
            amount: action.payload.amount,
            date: action.payload.date,
            updated_at: nowIso
          };
          updateData({ provisions: [newProv, ...(data.provisions || [])] });
        }
        break;
      }
      case 'DELETE_TRANSACTION': {
        const payload = action.payload as { transactionId?: string; description?: string; amount?: number };
        if (payload.transactionId) {
          onDeleteTransaction(payload.transactionId);
        } else {
          const match = data.transactions.find(t => {
            const matchesAmount = !payload.amount || Math.abs(t.amount - payload.amount) < 0.01;
            const matchesDesc = !payload.description || (t.note && t.note.toLowerCase().includes(payload.description.toLowerCase())) || t.category.toLowerCase().includes(payload.description.toLowerCase());
            return matchesAmount && matchesDesc;
          });
          if (match) {
            onDeleteTransaction(match.id);
          }
        }
        break;
      }
      case 'EXPORT_CSV': {
        const headers = ['ID', 'Date', 'Type', 'Category', 'Amount', 'Note', 'Wallet'];
        const rows = data.transactions.map(t => [
          t.id,
          t.date,
          t.type,
          t.category,
          t.amount,
          `"${(t.note || '').replace(/"/g, '""')}"`,
          data.wallets.find(w => w.id === t.walletId)?.name || 'Default'
        ]);
        const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        saveAs(blob, `trackxpense_export_${new Date().toISOString().split('T')[0]}.csv`);
        break;
      }
      case 'DELETE_ALL_DATA': {
        if (updateData) {
          updateData({
            transactions: [],
            debts: [],
            provisions: [],
            templates: [],
            streaks: {},
            balanceHistory: [],
            recurringRules: [],
            settings: {
              ...data.settings,
              budgetLimits: {}
            }
          });
        }
        break;
      }
    }
    patchMessage(msgId, {
      aiAction: { ...action, executed: true }
    });
  };

  const userName = data.profile?.name ? data.profile.name.split(' ')[0] : 'alif';
  const activeWalletObj = (data.wallets || []).find(w => w.id === data.currentWalletId);
  const activeWalletCurr = ExchangeRateService.normalizeSymbol(activeWalletObj?.currency || data.settings?.currencySymbol || '$');
  const activeWalletCode = ExchangeRateService.normalizeCode(activeWalletCurr);
  const sampleExpenseAmt = activeWalletCode === 'BDT' ? '250' : activeWalletCode === 'JPY' ? '1500' : '18';

  // 5 Dynamic Shortcuts ranked by Time of Day & Transaction Frequency (3 visible at a time)
  const suggestionCards = useMemo(() => {
    const hour = new Date().getHours();
    const mealSlot =
      hour >= 5 && hour < 11
        ? { label: 'Log Breakfast', category: 'Breakfast' }
        : hour >= 11 && hour < 16
          ? { label: 'Log Lunch', category: 'Lunch' }
          : hour >= 16 && hour < 19
            ? { label: 'Log Snacks & tea', category: 'Snacks' }
            : hour >= 19
              ? { label: 'Log Dinner', category: 'Dinner' }
              : { label: 'Log a late-night expense', category: 'Snacks' };

    // Most frequent expense category from recent ledger history
    const freqMap: Record<string, number> = {};
    (data.transactions || [])
      .filter(t => t.type === TransactionType.EXPENSE && t.category)
      .slice(0, 120)
      .forEach(t => {
        freqMap[t.category] = (freqMap[t.category] || 0) + 1;
      });
    const topCategory = Object.entries(freqMap).sort((a, b) => b[1] - a[1])[0]?.[0];

    const activeEvent = (data.events || []).find(e => e.isActive);

    return [
      {
        id: 'time-meal',
        icon: Receipt,
        title: mealSlot.label,
        prompt: `Log an expense: ${activeWalletCurr}${sampleExpenseAmt} for ${mealSlot.category} paid with Cash today`
      },
      {
        id: 'freq-category',
        icon: TrendUp,
        title: topCategory
          ? `Review my ${topCategory} spend this week`
          : 'Analyze my spending this week',
        prompt: topCategory
          ? `Analyze my ${topCategory} spending this week and compare it to my usual average`
          : 'Analyze my spending this week and highlight which categories had the largest expenses'
      },
      activeEvent
        ? {
            id: 'active-event',
            icon: Calendar,
            title: `Summarize ${activeEvent.name} spend`,
            prompt: `Summarize my expenses for the active event "${activeEvent.name}" and break them down by category`
          }
        : {
            id: 'runway',
            icon: Hourglass,
            title: 'Check my runway & burn rate',
            prompt: 'How many days of financial runway do I have left based on my current balance and burn rate?'
          },
      {
        id: 'budget-check',
        icon: Sliders,
        title: 'Check my category budget limits',
        prompt: 'Check my category budget limits and tell me if any are nearing or exceeding thresholds'
      },
      {
        id: 'recurring',
        icon: SpotifyIcon,
        title: 'Review subscriptions & upcoming bills',
        prompt: 'List all my active subscriptions, recurring expenses, and upcoming charges'
      }
    ];
  }, [data.transactions, data.events, activeWalletCurr, sampleExpenseAmt]);

  const visibleSuggestions = useMemo(
    () => suggestionCards.filter(card => !dismissedSuggestions.includes(card.id)).slice(0, 3),
    [suggestionCards, dismissedSuggestions]
  );

  const isAiEnabled = Boolean(data.settings?.enableAiParsing);

  // Dedicated Zero-AI Manual Mode view when AI is turned off (default state)
  if (!isAiEnabled) {
    return (
      <div className="w-full flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto my-auto animate-in fade-in select-none">
        <div className="mb-4">
          <AiStarIcon size={32} strokeWidth={1.5} className="text-[var(--text-muted)]" />
        </div>

        <span className="text-[10px] uppercase font-semibold tracking-[0.06em] text-[var(--text-muted)] block mb-1">
          Zero-AI Manual Mode
        </span>

        <h2 className="text-xl font-semibold text-[var(--text-primary)] tracking-tight mb-2">
          RabbAi Assistant is Off
        </h2>

        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mb-6">
          RabbAi is turned off by default. TrackXpense operates in strict manual mode with zero cloud AI inferences and complete local privacy. You can enable RabbAi anytime in Settings.
        </p>

        <div className="w-full bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[10px] p-4 text-left space-y-2.5 mb-6 text-[12px]">
          <div className="flex items-start gap-2.5 text-[var(--text-secondary)]">
            <Check size={14} strokeWidth={2} className="text-[var(--status-success-fg)] shrink-0 mt-0.5" />
            <span><strong>100% Private:</strong> Zero prompts or receipts are ever sent to cloud AI servers.</span>
          </div>
          <div className="flex items-start gap-2.5 text-[var(--text-secondary)]">
            <Check size={14} strokeWidth={2} className="text-[var(--status-success-fg)] shrink-0 mt-0.5" />
            <span><strong>Full Manual Ledger:</strong> Track, categorize, and budget expenses through your normal dashboard.</span>
          </div>
          <div className="flex items-start gap-2.5 text-[var(--text-secondary)]">
            <Check size={14} strokeWidth={2} className="text-[var(--status-success-fg)] shrink-0 mt-0.5" />
            <span><strong>Settings Control:</strong> Enable or disable anytime from the Settings menu.</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={() => {
              if (onOpenSettings) {
                onOpenSettings();
              } else {
                updateData?.({
                  settings: {
                    ...data.settings,
                    enableAiParsing: true
                  }
                });
              }
            }}
            className="w-full h-[38px] rounded-[6px] bg-[var(--accent-solid)] text-[var(--accent-text)] text-[13px] font-medium hover:opacity-90 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2 font-sans"
          >
            <span>Open Settings to Enable</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full h-[38px] rounded-[6px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-default)] text-[var(--text-primary)] text-[13px] font-medium transition-colors cursor-pointer flex items-center justify-center"
          >
            <span>Return to Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  const composeBoxContent = (
    <div className="w-full max-w-2xl mx-auto">
      {/* Selected Image Preview */}
      {selectedImage && (
        <div className="relative inline-block mb-2">
          <img src={selectedImage} alt="Receipt preview" className="w-12 h-12 object-cover rounded-[6px] border border-[var(--border-default)]" />
          <button
            onClick={() => setSelectedImage(null)}
            className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-black/80 rounded-full text-white flex items-center justify-center hover:bg-red-500 transition-colors cursor-pointer"
          >
            <X size={10} />
          </button>
        </div>
      )}

      {/* Tagging autocomplete popover if user types @ */}
      {tagMenuOpen && (
        <div className="mb-2 p-1.5 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[8px] shadow-xl text-[12px] space-y-1">
          <div className="text-[10px] uppercase font-mono text-[var(--text-muted)] px-2 py-0.5">
            Tag a wallet or category
          </div>
          <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto no-scrollbar">
            {data.wallets.map(w => (
              <button
                key={w.id}
                type="button"
                onClick={() => handleInsertTag(w.name)}
                className="px-2 py-1 rounded-[4px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <CreditCard size={12} strokeWidth={1.5} />
                <span>{w.name}</span>
              </button>
            ))}
            {data.categories.slice(0, 6).map(c => (
              <button
                key={c.id || c.name}
                type="button"
                onClick={() => handleInsertTag(c.name)}
                className="px-2 py-1 rounded-[4px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <FolderSimple size={12} strokeWidth={1.5} />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* The Compose Box: TrackXpense Rounded Identity -> Multi-line Box -> Fullscreen Editor */}
      <div className="relative w-full">
        {/* 1. Ambient Diffused Glow Aura */}
        <div
          aria-hidden="true"
          className={`absolute -inset-[2px] sm:-inset-[3px] rounded-[13px] sm:rounded-[15px] blur-[14px] sm:blur-[18px] transition-opacity duration-300 pointer-events-none ${
            isTypingActive ? 'opacity-70' : 'opacity-0'
          }`}
          style={{
            background: 'linear-gradient(135deg, #F6821F 0%, #FF7A00 25%, #FF3D71 55%, #A855F7 80%, #F6821F 100%)',
            backgroundSize: '250% 250%',
            animation: isTypingActive ? 'gradientGlowShift 4s ease infinite' : 'none',
          }}
        />

        {/* 2. Crisp 1px Gradient Border Frame */}
        <div
          aria-hidden="true"
          className={`absolute -inset-[1px] rounded-[11px] sm:rounded-[13px] transition-opacity duration-300 pointer-events-none ${
            isTypingActive ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            background: 'linear-gradient(135deg, #F6821F 0%, #FF7A00 25%, #FF3D71 55%, #A855F7 80%, #F6821F 100%)',
            backgroundSize: '250% 250%',
            animation: isTypingActive ? 'gradientGlowShift 4s ease infinite' : 'none',
          }}
        />

        {/* 3. Main Compose Box Interior (Preserves TrackXpense 10px/12px corner rounding, zero white focus ring) */}
        <div
          className={`relative z-10 w-full bg-[var(--bg-surface)] rounded-[10px] sm:rounded-[12px] transition-all duration-200 border ${
            isComposerExpanded
              ? 'p-3 flex flex-col min-h-[62dvh] sm:min-h-[70dvh]'
              : isMultiLine
                ? 'px-3 py-2.5 flex flex-col'
                : 'px-3 py-2 flex items-center gap-2'
          } ${
            isTypingActive
              ? 'border-transparent shadow-[0_0_24px_rgba(246,130,31,0.18)]'
              : 'border-[var(--border-default)] hover:border-[var(--accent)]/50 focus-within:border-[var(--accent)]/50'
          }`}
        >
          {/* Top-right Fullscreen Expand / Collapse Button (appears on multi-line or expanded) */}
          {(isMultiLine || isComposerExpanded) && (
            <button
              type="button"
              onClick={() => {
                Haptics.light();
                setIsComposerExpanded(prev => {
                  const next = !prev;
                  if (!next && textareaRef.current) {
                    requestAnimationFrame(() => {
                      if (!textareaRef.current) return;
                      textareaRef.current.style.height = '28px';
                      const h = Math.min(Math.max(textareaRef.current.scrollHeight, 28), 168);
                      textareaRef.current.style.height = `${h}px`;
                      setComposerHeight(h);
                    });
                  }
                  return next;
                });
                textareaRef.current?.focus();
              }}
              title={isComposerExpanded ? 'Collapse editor' : 'Fullscreen'}
              className="absolute top-2 right-2 z-20 w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-center transition-colors cursor-pointer"
            >
              {isComposerExpanded ? (
                <ArrowsInSimple size={14} strokeWidth={1.5} />
              ) : (
                <ArrowsOutSimple size={14} strokeWidth={1.5} />
              )}
            </button>
          )}

          {/* Single-line Left Attach Icon (only when in compact 1-line pill mode) */}
          {!isMultiLine && !isComposerExpanded && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
              title="Attach receipt image"
            >
              <Paperclip size={15} strokeWidth={1.5} />
            </button>
          )}

          {/* Expanding Textarea */}
          <textarea
            ref={textareaRef}
            rows={1}
            enterKeyHint="send"
            value={inputText}
            onChange={handleTextChange}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && isComposerExpanded) {
                e.preventDefault();
                setIsComposerExpanded(false);
                return;
              }
              handleKeyDown(e);
            }}
            onFocus={() => {
              setIsFocused(true);
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                if (window.scrollY !== 0) window.scrollTo(0, 0);
                if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
                if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
                if (hasMessages) {
                  setTimeout(() => scrollToLatestPrompt(lastUserMsgId || undefined, 'smooth'), 120);
                }
              }
            }}
            onBlur={() => setIsFocused(false)}
            placeholder="Ask RabbAi or type @ to tag..."
            className={`input-reset bg-transparent border-0 outline-none text-[13.5px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none leading-relaxed overflow-y-auto py-0.5 ${
              isComposerExpanded
                ? 'w-full flex-1 pr-8'
                : isMultiLine
                  ? 'w-full max-h-[168px] pr-8'
                  : 'flex-1 min-w-0 max-h-[28px]'
            }`}
            style={{
              minHeight: '28px',
              height: isComposerExpanded ? '100%' : `${composerHeight}px`,
              border: 'none',
              outline: 'none',
              boxShadow: 'none',
              background: 'transparent'
            }}
          />

          {/* Compact 1-Line Right Controls OR Multi-line Bottom Toolbar */}
          {!isMultiLine && !isComposerExpanded ? (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleListening}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                  isListening
                    ? 'bg-red-500/25 text-red-400 ring-1 ring-red-500/50 animate-pulse'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5'
                }`}
                title={isListening ? 'Stop listening' : 'Dictate with voice'}
              >
                <Microphone size={15} strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={() => setIsSupportModalOpen(true)}
                className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
                title="AI settings & shortcuts"
              >
                <Faders size={14} strokeWidth={1.5} />
              </button>

              {(inputText.trim() || selectedImage) && (
                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={isLoading}
                  className="w-7 h-7 rounded-full bg-[var(--accent)] hover:brightness-110 active:scale-95 text-white flex items-center justify-center disabled:opacity-30 transition-all shadow-sm cursor-pointer animate-in fade-in zoom-in-90 duration-150"
                  title="Send query"
                >
                  <ArrowUp size={14} weight="bold" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 transition-colors flex items-center justify-center cursor-pointer"
                  title="Attach receipt image"
                >
                  <Paperclip size={15} strokeWidth={1.5} />
                </button>

                <button
                  type="button"
                  onClick={toggleListening}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    isListening
                      ? 'bg-red-500/25 text-red-400 ring-1 ring-red-500/50 animate-pulse'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5'
                  }`}
                  title={isListening ? 'Stop listening' : 'Dictate with voice'}
                >
                  <Microphone size={15} strokeWidth={1.5} />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsSupportModalOpen(true)}
                  className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
                  title="AI settings & shortcuts"
                >
                  <Faders size={14} strokeWidth={1.5} />
                </button>

                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={(!inputText.trim() && !selectedImage) || isLoading}
                  className="w-7 h-7 rounded-full bg-[var(--accent)] hover:brightness-110 active:scale-95 text-white flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
                  title="Send query"
                >
                  <ArrowUp size={14} weight="bold" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Real-time Voice Listening Prompt */}
      {isListening && (
        <div className="flex items-center justify-between px-3 py-1.5 mt-2 bg-red-500/10 border border-red-500/30 rounded-[8px] text-[12px] text-red-400 animate-in fade-in duration-150">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-ping shrink-0" />
            <span className="truncate font-medium">Listening... Speak your expense</span>
          </div>
          <button
            type="button"
            onClick={stopListening}
            className="text-[11px] bg-red-500/25 hover:bg-red-500/40 text-red-200 px-2.5 py-0.5 rounded-[4px] font-medium cursor-pointer shrink-0 transition-colors"
          >
            Done
          </button>
        </div>
      )}

      {isTranscribing && (
        <div className="flex items-center gap-2 px-3 py-1.5 mt-2 bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[8px] text-[12px] text-[var(--text-secondary)] animate-pulse">
          <Waveform size={14} className="animate-spin text-[var(--accent)] shrink-0" />
          <span>Transcribing audio with Whisper AI...</span>
        </div>
      )}

      {speechError && (
        <div className="flex items-center justify-between px-3 py-1.5 mt-2 bg-amber-500/10 border border-amber-500/30 rounded-[8px] text-[11.5px] text-amber-300">
          <span className="min-w-0 pr-2">{speechError}</span>
          <button
            type="button"
            onClick={() => setSpeechError(null)}
            className="text-[10px] uppercase font-mono text-amber-300 hover:text-white shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div 
      className="w-full flex-1 min-h-0 flex flex-col h-full relative overflow-hidden select-none dot-matrix-canvas"
    >

      {/* Dynamic Glowing Dots Canvas (Exact 1:1 Phase Match with .dot-matrix-canvas) */}
      <div 
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none transition-opacity duration-300 ease-out z-0 dot-matrix-canvas--glow ${
          isTypingActive ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          maskImage: hasMessages
            ? 'radial-gradient(ellipse 520px 140px at 50% calc(100% - 38px), black 25%, transparent 75%)'
            : 'radial-gradient(ellipse 520px 160px at 50% 46%, black 25%, transparent 75%)',
          WebkitMaskImage: hasMessages
            ? 'radial-gradient(ellipse 520px 140px at 50% calc(100% - 38px), black 25%, transparent 75%)'
            : 'radial-gradient(ellipse 520px 160px at 50% 46%, black 25%, transparent 75%)',
        }}
      />

      {/* Hidden File Input for Receipt Attachment */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        onChange={handleImageUpload}
        className="hidden"
      />

      {/* ========================================================================= */}
      {/* CENTER WORKSPACE: Dot-Matrix Canvas with Landing State or Message Stream   */}
      {/* ========================================================================= */}
      <div 
        ref={chatContainerRef}
        onScroll={handleChatScroll}
        onWheel={(e) => {
          if (e.deltaY < 0) {
            isUserReadingHistoryRef.current = true;
          }
        }}
        onPointerDown={() => {
          isUserHoldingScrollRef.current = true;
        }}
        onPointerUp={() => {
          isUserHoldingScrollRef.current = false;
        }}
        onPointerCancel={() => {
          isUserHoldingScrollRef.current = false;
        }}
        onTouchStart={() => {
          isUserHoldingScrollRef.current = true;
        }}
        onTouchEnd={() => {
          isUserHoldingScrollRef.current = false;
        }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain overflow-x-hidden w-full max-w-full px-3.5 py-2 relative flex flex-col no-scrollbar z-10"
        style={
          hasMessages
            ? {
                overflowAnchor: 'none',
                WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 40px, black calc(100% - 72px), transparent 100%)',
                maskImage: 'linear-gradient(to bottom, transparent 0%, black 40px, black calc(100% - 72px), transparent 100%)'
              }
            : { overflowAnchor: 'none' }
        }
      >
        
        {/* Landing State: Centered Hero (Icon + Greeting + Compose Box + 3 Dismissible Minimal Shortcuts) */}
        {!hasMessages && (
          <div className={`w-full max-w-2xl mx-auto my-auto flex flex-col items-center justify-center transition-all duration-200 animate-in fade-in ${
            isComposerExpanded ? 'py-2 sm:py-4' : 'py-4 sm:py-8 space-y-3 sm:space-y-5'
          }`}>
            
            {/* RabbAi Hero Icon & Greeting (hidden in Fullscreen compose mode) */}
            {!isComposerExpanded && (
              <>
                <div className="relative flex items-center justify-center py-0.5 sm:py-1">
                  <img 
                    src="/rabAi icon.png" 
                    alt="RabbAi" 
                    className={`${isMobile && (isFocused || isKeyboardOpen) ? 'w-10 h-10' : 'w-14 h-14 sm:w-20 sm:h-20'} object-contain select-none transition-all duration-200`} 
                  />
                </div>

                <div className="text-center space-y-0.5 sm:space-y-1 px-2">
                  <h2 className="text-[18px] sm:text-[24px] font-semibold text-[var(--text-primary)]">
                    {greeting.title}
                  </h2>
                  <p className="text-[12px] sm:text-[13px] text-[var(--text-secondary)] leading-tight">
                    {greeting.subtitle}
                  </p>
                </div>
              </>
            )}

            {/* Centered Compose Box right beneath Greeting (Gemini/Claude blank-state layout) */}
            <div className="w-full pt-1">
              {composeBoxContent}
            </div>

            {/* Fixed-Height Slot for Top 3 of 5 Dynamic Shortcuts (Smooth dismiss & zero layout shift) */}
            {!isComposerExpanded && !isTallCompose && (
              <div className={`w-full h-[116px] overflow-hidden pt-1 transition-opacity duration-200 ${
                isMobile && (isFocused || isKeyboardOpen)
                  ? 'hidden opacity-0 pointer-events-none'
                  : 'block opacity-100'
              }`}>
                {visibleSuggestions.map((card) => {
                  const IconComp = card.icon;
                  const isDismissing = dismissingIds.includes(card.id);
                  return (
                    <div
                      key={card.id}
                      className={`w-full rounded-[8px] bg-transparent hover:bg-[var(--bg-surface-hover)]/70 flex items-center justify-between gap-2 transition-all duration-200 ease-out overflow-hidden group ${
                        isDismissing
                          ? 'opacity-0 max-h-0 -translate-y-1 mb-0 pointer-events-none'
                          : 'opacity-100 max-h-[36px] translate-y-0 mb-0.5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSend(card.prompt)}
                        className="flex-1 min-w-0 px-3 h-[36px] flex items-center gap-2.5 cursor-pointer text-left"
                      >
                        <IconComp size={14} strokeWidth={1.5} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] shrink-0 transition-colors" />
                        <span className="text-[13px] font-normal text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate transition-colors">
                          {card.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          Haptics.light();
                          setDismissingIds(prev => [...prev, card.id]);
                          setTimeout(() => {
                            setDismissedSuggestions(prev => [...prev, card.id]);
                            setDismissingIds(prev => prev.filter(id => id !== card.id));
                          }, 200);
                        }}
                        title="Dismiss suggestion"
                        aria-label={`Dismiss ${card.title}`}
                        className="mr-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all cursor-pointer shrink-0"
                      >
                        <X size={12} strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

          </div>
        )}

        {/* Message Stream (shrink-0 & no overflow-x-hidden so chatContainerRef is the single true scroller) */}
        {hasMessages && (
          <div className="w-full max-w-2xl mx-auto space-y-5 pt-6 pb-28 sm:pb-32 shrink-0">
            {displayMessages.map((msg) => {
              const isUser = msg.sender === 'user';
              
              if (isUser) {
                const isLastUser = msg.id === lastUserMsgId;
                const isEditing = editingMsgId === msg.id;
                return (
                  <div 
                    key={msg.id} 
                    data-msg-id={msg.id}
                    ref={isLastUser ? lastUserMessageRef : undefined}
                    data-user-message-last={isLastUser ? 'true' : undefined}
                    className="flex flex-col items-end space-y-1.5 group w-full max-w-full scroll-mt-12"
                  >
                    {isEditing ? (
                      <div className="w-full max-w-[85%] bg-[var(--bg-surface)] border border-[var(--accent)]/50 rounded-[12px] p-3 space-y-2.5 text-left shadow-lg">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleSaveEdit(msg.id);
                            } else if (e.key === 'Escape') {
                              setEditingMsgId(null);
                            }
                          }}
                          rows={2}
                          className="w-full bg-transparent border-0 outline-none text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none leading-relaxed"
                          autoFocus
                        />
                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-[var(--border-default)]">
                          <button
                            type="button"
                            onClick={() => setEditingMsgId(null)}
                            className="h-[24px] px-2 rounded-[4px] border border-[var(--border-default)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 transition-colors cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(msg.id)}
                            disabled={!editText.trim()}
                            className="btn btn--primary h-[24px] px-2.5 rounded-[4px] text-[11px] font-medium disabled:opacity-40 cursor-pointer"
                          >
                            Save &amp; Submit
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="max-w-[85%] bg-[var(--bg-subtle)] rounded-[12px] px-3.5 py-2.5 space-y-2 text-left break-words">
                        {msg.imageUrl && (
                          <div className="rounded-[8px] overflow-hidden max-w-[240px]">
                            <img src={msg.imageUrl} alt="Uploaded receipt" className="w-full h-auto object-cover" />
                          </div>
                        )}
                        <div className="text-[13px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap break-words">
                          {msg.text}
                        </div>
                      </div>
                    )}

                    {/* User Action Bar: Time + Icon-only Copy & Edit with rounded hover */}
                    {!isEditing && (
                      <div className="flex items-center gap-1 pr-0.5 text-[10px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity">
                        <span className="font-mono mr-1">{formatChatTime(msg.timestamp)}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.text)}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          title={copiedMsgId === msg.id ? 'Copied' : 'Copy prompt'}
                          aria-label="Copy prompt"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check size={13} className="text-emerald-400" />
                          ) : (
                            <Copy size={13} strokeWidth={1.5} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditText(msg.text);
                          }}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          title="Edit prompt"
                          aria-label="Edit prompt"
                        >
                          <PencilSimple size={13} strokeWidth={1.5} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              }

              const isLastAssistant = !isUser && msg.id === displayMessages[displayMessages.length - 1]?.id;
              const isStreamingNow = isLastAssistant && !streamedMessageIds.has(msg.id);

              return (
                <div 
                  key={msg.id} 
                  data-msg-id={msg.id} 
                  data-is-streaming={isStreamingNow ? 'true' : undefined}
                  className="flex flex-col items-start space-y-1.5 text-left group w-full max-w-full overflow-hidden"
                >
                  {/* Assistant Header */}
                  <div className="flex items-center gap-2.5 text-[12px] font-medium text-[var(--text-muted)] pl-0.5">
                    <img 
                      src="/rabAi icon.png" 
                      alt="RabbAi" 
                      className="w-8 h-8 object-contain shrink-0 select-none" 
                    />
                    <div className="flex items-center gap-2">
                      <span className="tracking-wide text-[var(--text-primary)] font-medium">RabbAi</span>
                      <span className="text-[10px] text-[var(--text-muted)] font-mono">
                        {formatChatTime(msg.timestamp)}
                      </span>
                    </div>
                  </div>

                  {/* Prose Body with Streamed Markdown */}
                  <div className="text-[13px] text-[var(--text-primary)] leading-relaxed pl-[42px] max-w-full break-words overflow-hidden">
                    <StreamedMarkdownRenderer 
                      content={msg.text} 
                      isStreaming={!streamedMessageIds.has(msg.id)}
                      onComplete={() => handleStreamComplete(msg.id)}
                      onTick={handleStreamTick}
                      charsPerTick={5}
                      tickIntervalMs={24}
                    />
                  </div>

                  {/* Extracted Transaction Card */}
                  {msg.extractedTransaction && (
                    <div className="ml-[42px] w-[calc(100%-42px)] max-w-sm rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-3.5 space-y-2.5 box-border">
                      <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-1.5">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
                          <Receipt size={12} strokeWidth={1.5} />
                          <span>Transaction Details</span>
                        </span>
                        <span className={`pill text-[10px] py-0.5 px-2 ${
                          msg.extractedTransaction.type === TransactionType.EXPENSE ? 'pill--error' : 'pill--success'
                        }`}>
                          {msg.extractedTransaction.type}
                        </span>
                      </div>

                      {editingCardMsgId === msg.id ? (
                        <div className="space-y-2 py-1">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={cardEditAmount}
                              onChange={(e) => setCardEditAmount(e.target.value)}
                              className="w-28 h-[30px] bg-[var(--bg-subtle)] border border-[var(--border-active)] rounded-[6px] px-2 text-[13px] font-mono text-[var(--text-primary)] outline-none"
                              autoFocus
                            />
                            <input
                              type="text"
                              value={cardEditDesc}
                              onChange={(e) => setCardEditDesc(e.target.value)}
                              placeholder="Note..."
                              className="flex-1 min-w-0 h-[30px] bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-[6px] px-2 text-[12px] text-[var(--text-primary)] outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingCardMsgId(null)}
                              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveCardEdit(msg.id, msg.extractedTransaction!)}
                              className="btn btn--primary h-[24px] px-2.5 text-[11px] rounded-[4px] cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-baseline justify-between">
                            <span className="text-[17px] font-semibold font-mono text-[var(--text-primary)]">
                              {activeWalletCurr}{msg.extractedTransaction.amount.toFixed(2)}
                            </span>
                            <span className="pill pill--muted text-[11px] py-0.5 px-2.5">
                              {msg.extractedTransaction.category}
                            </span>
                          </div>

                          {msg.extractedTransaction.description && (
                            <p className="text-[12px] text-[var(--text-secondary)] truncate">
                              {msg.extractedTransaction.description}
                            </p>
                          )}
                        </>
                      )}

                      {/* If date is missing on receipt, ask user for the date with picker */}
                      {msg.extractedTransaction.needsDate ? (
                        <div className="pt-2 space-y-2 border-t border-[var(--border-default)]">
                          <div className="text-[11px] text-[var(--status-warning-fg)] flex items-center gap-1.5 font-medium">
                            <Calendar size={13} strokeWidth={1.5} />
                            <span>Date missing on receipt. Select purchase date:</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              value={inputDates[msg.id] || new Date().toISOString().split('T')[0]}
                              onChange={(e) => setInputDates(prev => ({ ...prev, [msg.id]: e.target.value }))}
                              className="bg-[var(--bg-subtle)] text-[12px] text-[var(--text-primary)] px-2.5 py-1 rounded-[6px] border border-[var(--border-default)] focus:border-[var(--accent)] outline-none flex-1 font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => handleConfirmWithDate(
                                msg.id, 
                                msg.extractedTransaction!, 
                                inputDates[msg.id] || new Date().toISOString().split('T')[0]
                              )}
                              className="btn btn--primary text-[11px] h-[28px] px-2.5 rounded-[6px] font-medium cursor-pointer shrink-0"
                            >
                              Confirm &amp; Log
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-1">
                          {msg.extractedTransaction.isLogged ? (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                                <Check size={12} weight="bold" />
                                <span>Recorded ({msg.extractedTransaction.date || 'Today'})</span>
                              </span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCardMsgId(msg.id);
                                    setCardEditAmount(String(msg.extractedTransaction!.amount));
                                    setCardEditDesc(msg.extractedTransaction!.description || '');
                                  }}
                                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUndoLog(msg.id, msg.extractedTransaction!)}
                                  className="text-[11px] text-[var(--text-muted)] hover:text-red-400 transition-colors cursor-pointer"
                                >
                                  Undo
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleReLog(msg.id, msg.extractedTransaction!)}
                              className="btn btn--primary w-full h-[28px] text-[11.5px] rounded-[6px] cursor-pointer"
                            >
                              Log Transaction
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* AI Action Execution Card */}
                  {msg.aiAction && (
                    <div className="ml-[42px] w-[calc(100%-42px)] max-w-sm rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border-default)] p-3.5 space-y-2.5 box-border">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider font-medium text-[var(--text-muted)]">
                          Proposed Action
                        </span>
                        {msg.aiAction.executed && (
                          <span className="text-[10px] uppercase font-mono text-[var(--status-success-fg)] flex items-center gap-1 font-medium">
                            <Check size={11} weight="bold" />
                            Executed
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-[var(--text-primary)] font-medium">
                        {formatActionSummary(msg.aiAction)}
                      </p>
                      {msg.aiAction.executed ? (
                        <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)] flex items-center gap-1.5 font-medium">
                            <Check size={13} weight="bold" className="text-[var(--status-success-fg)]" />
                            <span>Action completed</span>
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)] uppercase tracking-wider">Confirmed</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleExecuteAction(msg.id, msg.aiAction!)}
                          className={`btn ${
                            msg.aiAction.type === 'DELETE_TRANSACTION' ||
                            msg.aiAction.type === 'DELETE_ALL_DATA' ||
                            msg.aiAction.type === 'DELETE_CATEGORY' ||
                            msg.aiAction.type === 'DELETE_WALLET' ||
                            msg.aiAction.type === 'REMOVE_BUDGET'
                              ? 'btn--danger'
                              : 'btn--primary'
                          } w-full h-[30px] text-[12px] rounded-[6px] font-medium cursor-pointer`}
                        >
                          {msg.aiAction.type === 'DELETE_TRANSACTION' || msg.aiAction.type === 'DELETE_ALL_DATA'
                            ? 'Confirm & Delete'
                            : msg.aiAction.type === 'DELETE_CATEGORY' || msg.aiAction.type === 'DELETE_WALLET'
                            ? 'Confirm Deletion'
                            : 'Confirm & Execute'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Assistant Actions: Icon-only Copy & Retry with rounded hover */}
                  <div className="flex items-center gap-1 pl-[38px] pt-1 text-[var(--text-muted)] opacity-70 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.id, msg.text)}
                      className="w-7 h-7 rounded-full flex items-center justify-center hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                      title={copiedMsgId === msg.id ? 'Copied' : 'Copy response'}
                      aria-label="Copy response"
                    >
                      {copiedMsgId === msg.id ? (
                        <Check size={13} className="text-emerald-400" />
                      ) : (
                        <Copy size={13} strokeWidth={1.5} />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRetry(msg.id)}
                      disabled={isLoading}
                      className="w-7 h-7 rounded-full flex items-center justify-center hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer disabled:opacity-40"
                      title="Regenerate response"
                      aria-label="Regenerate response"
                    >
                      <ArrowCounterClockwise size={13} strokeWidth={1.5} className={isLoading ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>
              );
            })}

            {isAnalyzing && (
              <div 
                data-is-analyzing="true"
                className="flex items-center gap-2.5 text-[12px] text-[var(--text-secondary)] pl-0.5 pt-2"
              >
                <CoinFlipLoader size={20} />
                <span className="text-[12px] text-[var(--text-secondary)]">RabbAi is thinking...</span>
              </div>
            )}

            <div ref={chatBottomRef} className="h-1 w-full" />

            {/* Dynamic Clamped Bottom Spacer: bridges only the gap needed to top-anchor the prompt, collapsing to 0 as AI answers */}
            <div ref={spacerRef} className="w-full pointer-events-none shrink-0 transition-[height] duration-300 ease-out" aria-hidden="true" />
          </div>
        )}

      </div>

      {/* Centered Scroll-to-Bottom Floating Action Pill */}
      {hasMessages && showScrollLatest && (
        <div className="absolute left-1/2 -translate-x-1/2 bottom-[92px] sm:bottom-[100px] z-30 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              Haptics.light();
              isUserReadingHistoryRef.current = false;
              setShowScrollLatest(false);
              if (chatContainerRef.current) {
                chatContainerRef.current.scrollTo({
                  top: chatContainerRef.current.scrollHeight,
                  behavior: 'smooth'
                });
              }
            }}
            aria-label="Scroll to bottom"
            className="w-8 h-8 rounded-full flex items-center justify-center bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-default)] shadow-lg backdrop-blur-md transition-all duration-200 cursor-pointer animate-in fade-in slide-in-from-bottom-2 select-none"
            title="Scroll to bottom"
          >
            <ArrowDown size={14} strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FLOATING BOTTOM COMPOSE BAR (WHEN CONVERSATION HAS MESSAGES)              */}
      {/* ========================================================================= */}
      {hasMessages && (
        <div className="absolute bottom-0 inset-x-0 px-3.5 pt-8 pb-[calc(8px+env(safe-area-inset-bottom,0px))] bg-gradient-to-t from-[var(--bg-page)] via-[var(--bg-page)]/90 to-transparent pointer-events-none z-20">
          <div className="pointer-events-auto">
            {composeBoxContent}
            <p className="text-center text-[10.5px] text-[var(--text-muted)] mt-1.5 select-none">
              RabbAi can make mistakes. Verify financial totals.
            </p>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SUPPORT & FAQ MODAL                                                       */}
      {/* ========================================================================= */}
      {isSupportModalOpen && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[12px] shadow-2xl max-w-md w-full p-4 space-y-3.5 text-[12.5px] animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-2.5">
              <div className="flex items-center gap-2">
                <Info size={16} className="text-[var(--accent)]" />
                <span className="font-medium text-[13px] text-[var(--text-primary)]">RabbAi Assistant Support</span>
              </div>
              <button
                onClick={() => setIsSupportModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-2 text-[var(--text-secondary)] leading-relaxed">
              <p>
                <strong className="text-[var(--text-primary)]">Smart Logging:</strong> Type natural language like <code className="bg-white/10 px-1 py-0.5 rounded text-[11px] font-mono text-[var(--text-primary)]">$15 for Lunch with Cash</code> to automatically parse and log transactions.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Receipt Scanning:</strong> Attach receipt photos using the paperclip button. RabbAi reads totals, vendors, and dates.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Resource Tagging:</strong> Type <code className="bg-white/10 px-1 py-0.5 rounded text-[11px] font-mono text-[var(--text-primary)]">@</code> to quickly tag wallets or categories.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">Voice Input:</strong> Click the microphone to speak your expense without typing.
              </p>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setIsSupportModalOpen(false)}
                className="btn btn--primary h-[28px] px-3 text-[11.5px] rounded-[6px]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
