import 'server-only';

import type {
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';

import {
  ACCOUNT_IDENTITIES_COLLECTION,
} from '@/lib/account-identity';

import {
  ACCOUNT_ACTIVATIONS_COLLECTION,
} from '@/lib/account-activation';

import {
  hasActiveStartupProfile,
} from '@/lib/legacy-startup-profile';

import {
  isValidProfessionalProfileUid,
} from '@/lib/professional-profile-validation';

import {
  assertStartupAccountActivated,
} from '@/services/account-activation-guard.service';

import {
  captureEmailOtpLifecycleFence,
} from '@/services/email/email-otp-lifecycle-fence.service';

export interface ProfileImageUploadAccountBinding {
  uid: string;
  email: string;
  authCreationTime: number;
}

export async function assertProfileImageUploadAccount(
  transaction: Transaction,
  db: Firestore,
  binding: ProfileImageUploadAccountBinding,
  expectedLifecycleFence?: string
): Promise<string> {
  const {
    uid,
    email,
    authCreationTime,
  } = binding;

  if (
    !isValidProfessionalProfileUid(uid) ||
    typeof email !== 'string' ||
    !email ||
    !Number.isSafeInteger(authCreationTime) ||
    authCreationTime <= 0
  ) {
    throw new Error('INVALID_UPLOAD_ACCOUNT_BINDING');
  }

  const identityRef = db
    .collection(ACCOUNT_IDENTITIES_COLLECTION)
    .doc(uid);

  const activationRef = db
    .collection(ACCOUNT_ACTIVATIONS_COLLECTION)
    .doc(uid);

  const startupRef = db
    .collection('users')
    .doc(uid);

  const [
    identitySnap,
    activationSnap,
    startupSnap,
  ] = await transaction.getAll(
    identityRef,
    activationRef,
    startupRef
  );

  const lifecycleFence =
    captureEmailOtpLifecycleFence(
      uid,
      identitySnap
    );

  if (
    expectedLifecycleFence !== undefined &&
    lifecycleFence !== expectedLifecycleFence
  ) {
    throw new Error(
      'PROFILE_IMAGE_UPLOAD_ACCOUNT_CHANGED'
    );
  }

  if (
    !startupSnap.exists ||
    !hasActiveStartupProfile(
      uid,
      startupSnap.data()
    )
  ) {
    throw new Error('ACCOUNT_NOT_ACTIVE');
  }

  assertStartupAccountActivated(
    uid,
    identitySnap,
    activationSnap,
    startupSnap,
    {
      email,
      authCreationTime,
    }
  );

  return lifecycleFence;
}
