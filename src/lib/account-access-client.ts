import type { User } from 'firebase/auth';

import type {
  AccountPortal,
  AccountProfilePresence,
  AccountStatus,
} from '@/lib/account-identity';

import type {
  PortalAccessDecision,
  StartupProfessionalRole,
  StartupActivationState,
} from '@/lib/account-authorization';

import type {
  EventOrganizerVerificationStatus,
} from '@/lib/event-organizer-profile';

export interface AccountAccessResponse {
  uid: string;
  status: AccountStatus | 'unprovisioned';
  startupActivationStatus: StartupActivationState;
  emailVerified: boolean;
  profiles: AccountProfilePresence;
  startupRoles: StartupProfessionalRole[];
  isAdmin: boolean;
  eventOrganizerVerificationStatus:
    EventOrganizerVerificationStatus | null;
  portals: Record<AccountPortal, PortalAccessDecision>;
}

export async function fetchAccountAccess(
  user: User,
  signal?: AbortSignal
): Promise<AccountAccessResponse> {
  const idToken = await user.getIdToken();

  const response = await fetch('/api/account/access', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    cache: 'no-store',
    signal,
  });

  if (response.status === 401) {
    throw new Error('UNAUTHENTICATED');
  }

  if (!response.ok) {
    throw new Error('ACCOUNT_ACCESS_UNAVAILABLE');
  }

  const account =
    await response.json() as AccountAccessResponse;

  if (
    account.uid !== user.uid ||
    typeof account.isAdmin !== 'boolean' ||
    (account.status === 'suspended' && account.isAdmin) ||
    ![
      'active',
      'suspended',
      'unprovisioned',
    ].includes(account.status) ||
    typeof account.portals?.startup?.allowed !== 'boolean' ||
    typeof account.portals?.event_organizer?.allowed !== 'boolean'
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  if (
    account.status !== 'active' &&
    (
      account.portals.startup.allowed ||
      account.portals.event_organizer.allowed
    )
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  if (
    ![
      'legacy',
      'not_applicable',
      'invalid',
      'pending_email_verification',
      'pending_phone_verification',
      'activated',
    ].includes(account.startupActivationStatus)
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  const activationPending =
    account.startupActivationStatus === 'pending_email_verification' ||
    account.startupActivationStatus === 'pending_phone_verification';

  if (
    activationPending &&
    (
      account.status !== 'active' ||
      account.isAdmin ||
      account.portals.startup.allowed ||
      account.portals.startup.reason !== 'ACCOUNT_ACTIVATION_REQUIRED'
    )
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  if (
    account.portals.startup.reason === 'ACCOUNT_ACTIVATION_REQUIRED' &&
    !activationPending
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  if (
    account.portals.startup.allowed &&
    account.startupActivationStatus !== 'legacy' &&
    account.startupActivationStatus !== 'activated'
  ) {
    throw new Error('INVALID_ACCOUNT_ACCESS_RESPONSE');
  }

  return account;
}
