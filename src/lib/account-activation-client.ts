import type { User } from 'firebase/auth';

import {
  fetchAccountAccess,
  type AccountAccessResponse,
} from '@/lib/account-access-client';

export async function recoverAccountActivation(
  user: User,
  signal?: AbortSignal
): Promise<AccountAccessResponse> {
  const account = await fetchAccountAccess(user, signal);

  if (
    account.status !== 'active' ||
    (
      account.startupActivationStatus !==
        'pending_email_verification' &&
      account.startupActivationStatus !==
        'pending_phone_verification'
    ) ||
    account.portals.startup.reason !==
      'ACCOUNT_ACTIVATION_REQUIRED'
  ) {
    return account;
  }

  const idToken = await user.getIdToken(true);

  const response = await fetch(
    '/api/auth/activation/recover',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
      cache: 'no-store',
      signal,
    }
  );

  if (!response.ok) {
    throw new Error('ACCOUNT_ACTIVATION_RECOVERY_FAILED');
  }

  const result = await response.json();

  if (
    result?.success !== true ||
    typeof result.updated !== 'boolean'
  ) {
    throw new Error('INVALID_ACTIVATION_RECOVERY_RESPONSE');
  }

  return fetchAccountAccess(user, signal);
}
