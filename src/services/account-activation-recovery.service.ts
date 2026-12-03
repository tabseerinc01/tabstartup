import 'server-only';

import { Timestamp } from 'firebase-admin/firestore';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  ACCOUNT_ACTIVATIONS_COLLECTION,
  resolveActivationStatus,
} from '@/lib/account-activation';

import {
  ACCOUNT_IDENTITIES_COLLECTION,
} from '@/lib/account-identity';

import {
  assertStartupAccountActivated,
} from '@/services/account-activation-guard.service';

import {
  getAccountActivationPolicy,
} from '@/services/account-activation-policy.service';

import {
  requireEmailOtpAccount,
} from '@/services/email/email-otp-account.service';

import {
  assertEmailOtpLifecycleFence,
} from '@/services/email/email-otp-lifecycle-fence.service';

import {
  readTransactionalEmailVerification,
} from '@/services/email/email-verification-transaction.service';

import {
  resolveLegacyStartupStatus,
} from '@/lib/legacy-startup-profile';

export async function recoverVerifiedAccountActivation(
  idToken: string
): Promise<boolean> {
  const account = await requireEmailOtpAccount(idToken);

  // Recovery is restricted to pending startup activation.
  // Preserve legacy and independent event organizer flows.
  if (account.requiresCustomEmailVerification !== true) {
    return false;
  }

  const { adminAuth, adminDb } = getFirebaseAdmin();

  const authUser = await adminAuth.getUser(account.uid);

  const authCreationTime =
    Date.parse(authUser.metadata.creationTime);

  if (
    authUser.disabled ||
    authUser.uid !== account.uid ||
    authUser.email !== account.email ||
    !Number.isFinite(authCreationTime) ||
    authCreationTime !==
      Date.parse(account.authAccountCreatedAt)
  ) {
    throw new Error('INVALID_ACCOUNT_ACTIVATION');
  }

  const identityRef = adminDb
    .collection(ACCOUNT_IDENTITIES_COLLECTION)
    .doc(account.uid);

  const activationRef = adminDb
    .collection(ACCOUNT_ACTIVATIONS_COLLECTION)
    .doc(account.uid);

  const startupRef = adminDb
    .collection('users')
    .doc(account.uid);

  return adminDb.runTransaction(async transaction => {
    const [
      identitySnap,
      activationSnap,
      startupSnap,
    ] = await transaction.getAll(
      identityRef,
      activationRef,
      startupRef
    );

    assertEmailOtpLifecycleFence(
      account.uid,
      account.lifecycleFence,
      identitySnap
    );

    if (
      !startupSnap.exists ||
      resolveLegacyStartupStatus(
        account.uid,
        startupSnap.data()
      ) !== 'active'
    ) {
      throw new Error('ACCOUNT_NOT_ACTIVE');
    }

    try {
      assertStartupAccountActivated(
        account.uid,
        identitySnap,
        activationSnap,
        startupSnap,
        {
          email: account.email,
          authCreationTime,
        }
      );

      // Legacy or already activated account.
      return false;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'ACCOUNT_ACTIVATION_REQUIRED'
      ) {
        throw error;
      }
    }

    const verification =
      await readTransactionalEmailVerification({
        transaction,
        db: adminDb,
        uid: account.uid,
        authUser,
        accountActive: true,
        requiresCustomEmailVerification: true,
      });

    if (
      !verification.emailVerified ||
      verification.source !== 'tabstartup_otp'
    ) {
      return false;
    }

    const activation = activationSnap.data()!;

    const policy = getAccountActivationPolicy();

    const nextStatus = resolveActivationStatus(
      true,
      false,
      policy
    );

    if (activation.status === nextStatus) {
      return false;
    }

    const now = Timestamp.now();

    transaction.update(activationRef, {
      status: nextStatus,
      emailVerifiedAt:
        activation.emailVerifiedAt ?? now,
      activatedAt:
        nextStatus === 'activated' ? now : null,
      updatedAt: now,
    });

    return true;
  });
}
