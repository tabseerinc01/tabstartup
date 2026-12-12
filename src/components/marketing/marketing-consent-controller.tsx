'use client';

import { useEffect } from 'react';
import {
  trackMetaPixelEvent,
  revokeMetaPixelConsent,
} from '@/lib/marketing/meta-pixel';
import {
  captureMetaAttribution,
} from '@/lib/marketing/meta-attribution';
import { usePathname } from 'next/navigation';

import {
  CONSENT_CHANGE_EVENT,
  CONSENT_STORAGE_KEY,
  hasMarketingConsent,
} from '@/lib/marketing/cookie-consent';

import {
  clearMetaMarketingCookies,
} from '@/lib/marketing/meta-cookie-cleanup';

let lastTrackedPath: string | null = null;

export function MarketingConsentController() {
  const pathname = usePathname();

  useEffect(() => {
    function synchronize() {
      if (!hasMarketingConsent()) {
        lastTrackedPath = null;
        revokeMetaPixelConsent();
        clearMetaMarketingCookies();
        return;
      }

      const path = window.location.pathname;

      const allowed =
        path === '/' ||
        path === '/events' ||
        new RegExp('^/events/[a-z0-9-]+$').test(path);

      if (
        process.env.NEXT_PUBLIC_META_CAPI_ENABLED
          !== 'true'
      ) return;

      const registrationPath =
        path === '/signup' ||
        path === '/signup/verification' ||
        new RegExp('^/events/[a-z0-9-]+/register$').test(path);

      if (allowed || registrationPath) {
        captureMetaAttribution();
      }

      if (!allowed) {
        lastTrackedPath = null;
        return;
      }

      if (lastTrackedPath === path) return;

      lastTrackedPath = path;

      const eventId = crypto.randomUUID();

      trackMetaPixelEvent('PageView', eventId);

      if (/^\/events\/[a-z0-9-]+$/.test(path)) {
        trackMetaPixelEvent(
          'ViewContent',
          eventId + '-content'
        );
      }

      void fetch('/api/marketing/page-view', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Meta-Event-ID': eventId,
        },
        cache: 'no-store',
      }).catch(() => {});
    }

    function handleStorage(event: StorageEvent) {
      if (
        event.key === CONSENT_STORAGE_KEY ||
        event.key === null
      ) synchronize();
    }

    synchronize();

    window.addEventListener(
      CONSENT_CHANGE_EVENT,
      synchronize
    );

    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', synchronize);
    window.addEventListener('pageshow', synchronize);

    return () => {
      window.removeEventListener(
        CONSENT_CHANGE_EVENT,
        synchronize
      );

      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', synchronize);
      window.removeEventListener('pageshow', synchronize);
    };
  }, [pathname]);

  return null;
}
