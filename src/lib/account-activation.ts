export const ACCOUNT_ACTIVATIONS_COLLECTION =
  'accountActivations' as const;

export const ACCOUNT_ACTIVATION_SCHEMA_VERSION = 1 as const;

export type AccountActivationStatus =
  | 'pending_email_verification'
  | 'pending_phone_verification'
  | 'activated';

export interface AccountActivationPolicy {
  emailVerificationRequired: true;
  phoneVerificationEnabled: boolean;
  phoneVerificationRequired: boolean;
}

export interface AccountActivationRecord {
  uid: string;
  email: string;
  authCreationTime: number;
  schemaVersion: typeof ACCOUNT_ACTIVATION_SCHEMA_VERSION;
  status: AccountActivationStatus;
  emailVerifiedAt: unknown;
  phoneVerifiedAt: unknown;
  activatedAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export function resolveActivationStatus(
  emailVerified: boolean,
  phoneVerified: boolean,
  policy: AccountActivationPolicy
): AccountActivationStatus {
  if (!emailVerified) {
    return 'pending_email_verification';
  }

  if (policy.phoneVerificationRequired && !phoneVerified) {
    return 'pending_phone_verification';
  }

  return 'activated';
}
