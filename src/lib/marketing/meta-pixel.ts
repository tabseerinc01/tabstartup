'use client';

import { hasMarketingConsent } from './cookie-consent';

type PixelFunction = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push?: PixelFunction;
  loaded?: boolean;
  version?: string;
};

type PixelWindow = Window & {
  fbq?: PixelFunction;
  _fbq?: PixelFunction;
};

let initialized = false;
let consentGranted = false;

export function initializeMetaPixel(): boolean {
  if (typeof window === 'undefined') return false;

  if (
    process.env.NEXT_PUBLIC_META_PIXEL_ENABLED !== 'true'
  ) return false;

  if (window.location.origin !== 'https://tabstartup.com') {
    return false;
  }

  if (!hasMarketingConsent()) return false;

  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;

  if (!pixelId || !/^\d{10,20}$/.test(pixelId)) {
    return false;
  }

  const w = window as PixelWindow;

  try {
    if (!initialized) {
      if (w.fbq) return false;

      const fbq = ((...args: unknown[]) => {
        if (fbq.callMethod) {
          fbq.callMethod(...args);
        } else {
          fbq.queue.push(args);
        }
      }) as PixelFunction;

      fbq.queue = [];
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';

      w.fbq = fbq;
      w._fbq = fbq;

      fbq('consent', 'grant');
      fbq('set', 'autoConfig', false, pixelId);
      fbq('init', pixelId);

      const script = document.createElement('script');
      script.id = 'tabstartup-meta-pixel';
      script.async = true;
      script.src =
        'https://connect.facebook.net/en_US/fbevents.js';

      document.head.appendChild(script);

      initialized = true;
      consentGranted = true;
    }

    if (!consentGranted) {
      w.fbq?.('consent', 'grant');
      consentGranted = true;
    }

    return true;
  } catch {
    return false;
  }
}

export function revokeMetaPixelConsent(): void {
  if (typeof window === 'undefined') return;
  if (!initialized || !consentGranted) return;

  try {
    (window as PixelWindow).fbq?.('consent', 'revoke');
  } finally {
    consentGranted = false;
  }
}

export function trackMetaPixelEvent(
  name: 'PageView' | 'ViewContent',
  eventId: string
): void {
  if (!hasMarketingConsent()) return;
  if (!initializeMetaPixel()) return;

  if (!/^[a-zA-Z0-9-]{1,100}$/.test(eventId)) return;

  try {
    (window as PixelWindow).fbq?.(
      'track',
      name,
      {},
      { eventID: eventId }
    );
  } catch {
    // Marketing must not interrupt navigation.
  }
}
