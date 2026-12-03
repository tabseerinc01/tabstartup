'use client';

import { PhoneVerificationCard } from '@/components/account/phone-verification-card';
import {
  useCallback,
  useEffect,
  useState,
} from 'react';

import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';

import { useAuth, useUser } from '@/firebase';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';

import {
  EmailVerificationCard,
} from '@/components/account/email-verification-card';

import {
  usePortalAccess,
} from '@/hooks/use-portal-access';

import {
  recoverAccountActivation,
} from '@/lib/account-activation-client';

import {
  sanitizeAccountReturnTo,
  resolveAccountLoginDestination,
} from '@/lib/safe-account-redirect';

function getRequestedDestination() {
  return sanitizeAccountReturnTo(
    new URLSearchParams(window.location.search).get('returnTo')
  );
}

export default function SignupVerificationPage() {
  const router = useRouter();
  const auth = useAuth();
  const { user, isUserLoading } = useUser();

  const access = usePortalAccess(
    user,
    isUserLoading,
    'startup'
  );

  const [emailVerification, setEmailVerification] =
    useState<{
      uid: string;
      email: string | null;
      verified: boolean | null;
    } | null>(null);

  const emailVerified =
    user &&
    emailVerification?.uid === user.uid &&
    emailVerification.email === user.email
      ? emailVerification.verified
      : null;

  const [recovering, setRecovering] =
    useState(false);

  const [recoveryAttempt, setRecoveryAttempt] =
    useState(0);

  const [error, setError] =
    useState<string | null>(null);

  const account = access.account;

  const activationPending =
    account?.status === 'active' &&
    account.portals.startup.reason ===
      'ACCOUNT_ACTIVATION_REQUIRED';

  useEffect(() => {
    if (isUserLoading) return;

    if (!user) {
      router.replace('/login');
      return;
    }

    if (
      access.status === 'allowed' &&
      access.account
    ) {
      router.replace(
        resolveAccountLoginDestination(
          access.account,
          getRequestedDestination()
        ) || '/dashboard'
      );
    }
  }, [
    user,
    isUserLoading,
    access.status,
    access.account,
    router,
  ]);

  const handleVerificationChange = useCallback(
    (verified: boolean | null) => {
      if (!user) return;

      setEmailVerification({
        uid: user.uid,
        email: user.email,
        verified,
      });
    },
    [user]
  );

  useEffect(() => {
    setError(null);
    setRecovering(false);
  }, [user?.uid, user?.email]);

  useEffect(() => {
    if (
      !user ||
      !activationPending ||
      (
        account?.startupActivationStatus !==
          'pending_phone_verification' &&
        (
          account?.startupActivationStatus !==
            'pending_email_verification' ||
          emailVerified !== true
        )
      )
    ) {
      setRecovering(false);
      return;
    }

    const controller = new AbortController();

    setRecovering(true);
    setError(null);

    recoverAccountActivation(user, controller.signal)
      .then(next => {
        if (controller.signal.aborted) return;

        if (
          next.status === 'active' &&
          next.portals.startup.allowed
        ) {
          router.replace(
            resolveAccountLoginDestination(
              next,
              getRequestedDestination()
            ) || '/dashboard'
          );
          return;
        }

        if (
          next.startupActivationStatus ===
          'pending_phone_verification'
        ) {
          if (
            account?.startupActivationStatus !==
            'pending_phone_verification'
          ) {
            access.retry();
          }

          return;
        }

        setError(
          'Account activation is incomplete. Please refresh and try again.'
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(
            'Unable to complete account activation. Please try again.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRecovering(false);
        }
      });

    return () => controller.abort();
  }, [
    user,
    activationPending,
    account?.startupActivationStatus,
    emailVerified,
    recoveryAttempt,
    router,
  ]);

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      router.replace('/login');
    } catch {
      setError('Unable to sign out. Please try again.');
    }
  };

  if (
    isUserLoading ||
    !user ||
    access.status === 'loading' ||
    access.status === 'allowed'
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/20 p-4">
      <Logo className="mb-8" />

      <div className="w-full max-w-md space-y-5">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-bold">
            Activate your account
          </h1>
          <p className="text-sm text-muted-foreground">
            Complete the required verification to access
            your TabStartup dashboard.
          </p>
        </div>

        {activationPending &&
          account?.startupActivationStatus ===
            'pending_email_verification' && (
            <EmailVerificationCard
              user={user}
              mode="activation"
              onVerificationChange={
                handleVerificationChange
              }
            />
          )}

        {activationPending &&
          account?.startupActivationStatus ===
            'pending_phone_verification' && (
            <PhoneVerificationCard
              user={user}
              mode="activation"
              onVerified={() => access.retry()}
            />
          )}

        {!activationPending && (
          <div className="rounded-xl border bg-background p-5 text-sm">
            {account?.status === 'suspended'
              ? 'Your account is suspended.'
              : 'Account activation is unavailable. Please refresh or contact support.'}
          </div>
        )}

        {recovering && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 text-sm"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Completing account activation...
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={recovering}
          onClick={() => {
            setError(null);

            if (
              account?.startupActivationStatus ===
                'pending_phone_verification' ||
              emailVerified === true
            ) {
              setRecoveryAttempt(value => value + 1);
            } else {
              access.retry();
            }
          }}
        >
          Refresh account status
        </Button>

        <Button
          type="button"
          variant="ghost"
          className="w-full"
          onClick={handleSignOut}
        >
          Sign out
        </Button>
      </div>
    </main>
  );
}
