import { Capacitor } from '@capacitor/core';
import { Haptics as CapHaptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Dynamic Haptic Feedback Utility
 * Uses native @capacitor/haptics (iOS Taptic Engine & Android HapticFeedback) when running in Capacitor,
 * falling back to the Web Vibration API on Android browsers.
 */
const isNative = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export const Haptics = {
  /**
   * Light impact for tactile press / toggle / snap feedback
   */
  light: () => {
    if (isNative()) {
      CapHaptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(10);
    }
  },

  /**
   * Selection tick for pickers / segmented controls
   */
  selection: () => {
    if (isNative()) {
      CapHaptics.selectionChanged().catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(8);
    }
  },

  /**
   * Success notification for committed actions (e.g., transaction saved, vault unlocked)
   */
  success: () => {
    if (isNative()) {
      CapHaptics.notification({ type: NotificationType.Success }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([15, 30, 15]);
    }
  },

  /**
   * Warning notification for budget alerts / destructive confirmations
   */
  warning: () => {
    if (isNative()) {
      CapHaptics.notification({ type: NotificationType.Warning }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([40, 40, 40]);
    }
  },

  /**
   * Error notification for invalid passcode / failed operation
   */
  error: () => {
    if (isNative()) {
      CapHaptics.notification({ type: NotificationType.Error }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([60, 40, 60, 40, 60]);
    }
  }
};
