'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';

import {
  readCookieConsent,
  saveCookieConsent,
  CONSENT_CHANGE_EVENT,
} from '@/lib/marketing/cookie-consent';

export const OPEN_COOKIE_SETTINGS_EVENT =
  'tabstartup:open-cookie-settings';

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const sync = () => {
      const consent = readCookieConsent();
      setMarketing(consent?.marketing === true);
      setVisible(!consent);
    };

    const openSettings = () => {
      setMarketing(
        readCookieConsent()?.marketing === true
      );
      setError('');
      setCustomizing(true);
      setVisible(true);
    };

    sync();

    window.addEventListener(
      OPEN_COOKIE_SETTINGS_EVENT,
      openSettings
    );

    window.addEventListener(
      CONSENT_CHANGE_EVENT,
      sync
    );

    window.addEventListener('storage', sync);

    return () => {
      window.removeEventListener(
        OPEN_COOKIE_SETTINGS_EVENT,
        openSettings
      );

      window.removeEventListener(
        CONSENT_CHANGE_EVENT,
        sync
      );

      window.removeEventListener('storage', sync);
    };
  }, []);

  function save(allowed: boolean) {
    try {
      saveCookieConsent(allowed);
      setError('');
      setVisible(false);
      setCustomizing(false);
    } catch {
      setError(
        'Unable to save preferences. Marketing tracking remains disabled until consent can be saved.'
      );
    }
  }

  if (!visible) return null;

  return (
    <section
      role="region"
      aria-label="Cookie preferences"
      className="fixed inset-x-0 bottom-0 z-50 border-t bg-background p-4 shadow-lg sm:p-6"
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <h2 className="text-lg font-semibold">
          Your privacy choices
        </h2>

        <p className="text-sm text-muted-foreground">
          TabStartup uses essential technologies to
          operate the platform. With your permission,
          we also use marketing technologies to measure
          advertising performance.
          {' '}
          <Link
            href="/privacy"
            className="underline"
          >
            Privacy Policy
          </Link>
        </p>

        {customizing && (
          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium">
                  Essential
                </p>
                <p className="text-sm text-muted-foreground">
                  Required for platform functionality.
                </p>
              </div>

              <span className="text-sm">
                Always active
              </span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium">
                  Marketing
                </p>
                <p className="text-sm text-muted-foreground">
                  Advertising and conversion measurement.
                </p>
              </div>

              <Switch
                aria-label="Allow marketing tracking"
                checked={marketing}
                onCheckedChange={setMarketing}
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => save(false)}
          >
            Reject All
          </Button>

          <Button
            variant="outline"
            onClick={() => {
              if (customizing) {
                save(marketing);
              } else {
                setCustomizing(true);
              }
            }}
          >
            {customizing
              ? 'Save Preferences'
              : 'Customize'}
          </Button>

          <Button onClick={() => save(true)}>
            Accept All
          </Button>
        </div>
      </div>
    </section>
  );
}
