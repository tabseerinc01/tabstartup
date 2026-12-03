'use client';

import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  fetchPhoneVerificationStatus,
  sendPhoneVerificationOtp,
  verifyPhoneVerificationOtp,
  PhoneVerificationError,
  type PhoneVerificationStatus,
  type PhoneOtpChallenge,
} from '@/lib/phone-verification-client';

interface Props {
  user: User;
  mode?: 'profile' | 'activation';
  onVerified?: () => void;
}

function errorMessage(error: unknown): string {
  const status = error instanceof PhoneVerificationError
    ? error.status
    : '';

  switch (status) {
    case 'invalid_code':
      return 'Incorrect verification code.';
    case 'locked':
      return 'Too many attempts. Request a new code.';
    case 'expired':
      return 'Your verification code has expired.';
    case 'resend_cooldown':
      return 'Please wait before requesting another code.';
    case 'rate_limited':
      return 'Too many requests. Please try again later.';
    case 'disabled':
      return 'SMS verification is currently unavailable.';
    case 'auth_refresh_required':
      return 'Please refresh your account status.';
    case 'no_active_challenge':
      return 'Request a new verification code.';
    default:
      return 'Unable to complete phone verification. Please try again.';
  }
}

export function PhoneVerificationCard(props: Props) {
  return (
    <PhoneVerificationContent
      key={JSON.stringify([
        props.user.uid,
        props.user.email,
      ])}
      {...props}
    />
  );
}

function PhoneVerificationContent({
  user,
  mode = 'profile',
  onVerified,
}: Props) {
  const [status, setStatus] =
    useState<PhoneVerificationStatus | null>(null);

  const [challenge, setChallenge] =
    useState<PhoneOtpChallenge | null>(null);

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const [resendAt, setResendAt] = useState(0);

  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    setLoading(true);
    setError(null);

    fetchPhoneVerificationStatus(user, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setStatus(result);
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setStatus(null);
          setError(errorMessage(error));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [user, refresh]);

  useEffect(() => {
    return () => operation.current?.abort();
  }, []);

  useEffect(() => {
    if (!challenge) return;

    const timer = window.setInterval(
      () => setClock(Date.now()),
      1000
    );

    return () => window.clearInterval(timer);
  }, [challenge]);

  const resendRemaining = Math.max(
    0,
    Math.ceil((resendAt - clock) / 1000)
  );

  const expired =
    challenge !== null &&
    clock >= challenge.expiresAt;

  async function runAction(
    action: (signal: AbortSignal) => Promise<void>
  ) {
    if (operation.current) return;

    const controller = new AbortController();
    operation.current = controller;

    setBusy(true);
    setError(null);

    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(errorMessage(error));
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
      }

      if (!controller.signal.aborted) {
        setBusy(false);
      }
    }
  }

  async function confirmVerification(signal: AbortSignal) {
    const result =
      await fetchPhoneVerificationStatus(user, signal);

    if (signal.aborted) return;

    setStatus(result);
    setChallenge(null);
    setCode('');

    if (!result.phoneVerified) {
      throw new PhoneVerificationError('invalid_response');
    }

    onVerified?.();
  }

  function handleSend() {
    if (
      !status?.enabled ||
      status.status !== 'unverified' ||
      Date.now() < resendAt
    ) return;

    void runAction(async signal => {
      const result =
        await sendPhoneVerificationOtp(user, signal);

      if (signal.aborted) return;

      if (!result) {
        await confirmVerification(signal);
        return;
      }

      setChallenge(result);
      setCode('');
      setClock(Date.now());
      setResendAt(
        Date.now() + result.resendAfterSeconds * 1000
      );
    });
  }

  function handleVerify() {
    if (
      !status?.enabled ||
      !challenge ||
      Date.now() >= challenge.expiresAt ||
      !/^[0-9]{6}$/.test(code)
    ) return;

    void runAction(async signal => {
      await verifyPhoneVerificationOtp(
        user,
        challenge.challengeId,
        code,
        signal
      );

      if (!signal.aborted) {
        await confirmVerification(signal);
      }
    });
  }

  return (
    <section className="space-y-4 rounded-xl border bg-background p-5">
      <div>
        <h3 className="font-semibold">Phone Verification</h3>
        <p className="text-sm text-muted-foreground">
          {mode === 'activation'
            ? 'Complete your phone verification.'
            : 'Manage your account phone verification status.'}
        </p>
      </div>

      {loading && (
        <p role="status" className="text-sm">
          Loading phone verification status...
        </p>
      )}

      {!loading && status && (
        <>
          {status.maskedPhoneNumber && (
            <p className="text-sm font-medium">
              {status.maskedPhoneNumber}
            </p>
          )}

          {status.phoneVerified ? (
            <p className="text-sm font-medium text-green-600">
              Verified
            </p>
          ) : status.status === 'needs_review' ? (
            <p className="text-sm text-destructive">
              Verification needs review. Please contact support.
            </p>
          ) : !status.phoneNumberPresent ? (
            <p className="text-sm text-muted-foreground">
              No phone number registered.
            </p>
          ) : (
            <p className="text-sm font-medium">
              Not verified
            </p>
          )}

          {!status.enabled && !status.phoneVerified && (
            <p className="text-sm text-muted-foreground">
              SMS verification is currently unavailable.
              {mode === 'activation'
                ? ' Please refresh your account status or contact support.'
                : ''}
            </p>
          )}

          {status.enabled &&
            status.status === 'unverified' && (
              <div className="space-y-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || resendRemaining > 0}
                  onClick={handleSend}
                >
                  {resendRemaining > 0
                    ? 'Resend in ' + resendRemaining + 's'
                    : challenge
                      ? 'Resend code'
                      : 'Send verification code'}
                </Button>

                {challenge && !expired && (
                  <>
                    <Input
                      aria-label="Phone verification code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="6-digit code"
                      maxLength={6}
                      value={code}
                      disabled={busy}
                      onChange={event =>
                        setCode(
                          event.target.value
                            .replace(/[^0-9]/g, '')
                            .slice(0, 6)
                        )
                      }
                    />

                    <Button
                      type="button"
                      disabled={busy || code.length !== 6}
                      onClick={handleVerify}
                    >
                      Verify phone
                    </Button>
                  </>
                )}

                {expired && (
                  <p className="text-sm text-muted-foreground">
                    Code expired. Request a new code.
                  </p>
                )}
              </div>
            )}
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <Button
        type="button"
        variant="ghost"
        disabled={busy || loading}
        onClick={() => setRefresh(value => value + 1)}
      >
        Refresh status
      </Button>
    </section>
  );
}
