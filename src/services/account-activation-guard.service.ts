import 'server-only';

import { Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';

import {
  ACCOUNT_ACTIVATION_SCHEMA_VERSION,
  type AccountActivationStatus,
} from '@/lib/account-activation';

import {
  assertGlobalAccountNotSuspended,
} from '@/services/account-suspension-guard.service';

function timestampMillis(value: unknown): number {
  if (!(value instanceof Timestamp)) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  const millis = value.toMillis();

  if (!Number.isFinite(millis) || millis <= 0) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  return millis;
}

export function resolveStartupActivationStatus(
  uid: string,
  identitySnap: DocumentSnapshot,
  activationSnap: DocumentSnapshot,
  startupSnap: DocumentSnapshot,
  authBinding: {
    email: string;
    authCreationTime: number;
  }
): AccountActivationStatus | 'legacy' {
  assertGlobalAccountNotSuspended(uid, identitySnap);

  if (
    activationSnap.id !== uid ||
    startupSnap.id !== uid
  ) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  const identity = identitySnap.data();
  const activation = activationSnap.data();
  const startup = startupSnap.data();

  const hasActivationMarker =
    identity?.activationRequired !== undefined ||
    identity?.activationSchemaVersion !== undefined ||
    startup?.activationRequired !== undefined ||
    startup?.activationSchemaVersion !== undefined;

  if (!hasActivationMarker && !activationSnap.exists) {
    return 'legacy';
  }

  if (
    !identity ||
    !startup ||
    startup.uid !== uid ||
    startup.activationRequired !== true ||
    startup.activationSchemaVersion !==
      ACCOUNT_ACTIVATION_SCHEMA_VERSION ||
    identity.activationRequired !== true ||
    identity.activationSchemaVersion !==
      ACCOUNT_ACTIVATION_SCHEMA_VERSION ||
    !activation ||
    activation.uid !== uid ||
    activation.schemaVersion !==
      ACCOUNT_ACTIVATION_SCHEMA_VERSION ||
    activation.email !== authBinding.email ||
    identity.email !== authBinding.email ||
    !Number.isFinite(authBinding.authCreationTime) ||
    activation.authCreationTime !==
      authBinding.authCreationTime
  ) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  if (
    activation.status === 'pending_email_verification' ||
    activation.status === 'pending_phone_verification'
  ) {
    const createdAt = timestampMillis(activation.createdAt);
    const updatedAt = timestampMillis(activation.updatedAt);

    if (
      createdAt < authBinding.authCreationTime ||
      updatedAt < createdAt ||
      updatedAt > Date.now() ||
      activation.activatedAt !== null ||
      activation.phoneVerifiedAt !== null
    ) {
      throw new Error('INVALID_ACCOUNT_ACTIVATION');
    }

    if (activation.status === 'pending_email_verification') {
      if (activation.emailVerifiedAt !== null) {
        throw new Error('INVALID_ACCOUNT_ACTIVATION');
      }
    } else {
      const emailVerifiedAt =
        timestampMillis(activation.emailVerifiedAt);

      if (
        emailVerifiedAt < createdAt ||
        emailVerifiedAt > updatedAt
      ) {
        throw new Error('INVALID_ACCOUNT_ACTIVATION');
      }
    }

    return activation.status;
  }

  if (activation.status !== 'activated') {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  const createdAt = timestampMillis(activation.createdAt);
  const emailVerifiedAt = timestampMillis(activation.emailVerifiedAt);
  const activatedAt = timestampMillis(activation.activatedAt);
  const updatedAt = timestampMillis(activation.updatedAt);

  if (
    createdAt < authBinding.authCreationTime ||
    emailVerifiedAt < createdAt ||
    activatedAt < emailVerifiedAt ||
    updatedAt < activatedAt ||
    updatedAt > Date.now()
  ) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  if (activation.phoneVerifiedAt !== null) {
    const phoneVerifiedAt =
      timestampMillis(activation.phoneVerifiedAt);

    if (
      phoneVerifiedAt < createdAt ||
      phoneVerifiedAt > updatedAt
    ) {
      throw new Error('INVALID_ACCOUNT_ACTIVATION');
    }
  }
  return 'activated';
}

export function assertStartupAccountActivated(
  uid: string,
  identitySnap: DocumentSnapshot,
  activationSnap: DocumentSnapshot,
  startupSnap: DocumentSnapshot,
  authBinding: {
    email: string;
    authCreationTime: number;
  }
): void {
  const status = resolveStartupActivationStatus(
    uid,
    identitySnap,
    activationSnap,
    startupSnap,
    authBinding
  );

  if (status !== 'legacy' && status !== 'activated') {
    throw new Error('ACCOUNT_ACTIVATION_REQUIRED');
  }
}
