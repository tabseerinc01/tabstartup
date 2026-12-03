import 'server-only';

import {
  Timestamp,
  type Firestore,
} from 'firebase-admin/firestore';

import {
  PROFILE_IMAGE_UPLOADS_COLLECTION,
  isValidProfileImageUploadId,
} from '@/lib/profile-image-upload';

import {
  assertProfileImageUploadAccount,
  type ProfileImageUploadAccountBinding,
} from '@/services/profile-image-upload-account-guard.service';

import {
  validateProfileImageUploadRecord,
} from '@/services/profile-image-upload-record.service';

import {
  validateProfileImageFinalizationState,
  assertProfileImageFinalizationClaim,
  type ProfileImageFinalizationState,
} from '@/services/profile-image-upload-finalization-state.service';

export async function completeProfileImageFinalization(
  db: Firestore,
  binding: ProfileImageUploadAccountBinding,
  input: {
    uploadId: string;
    expectedState: ProfileImageFinalizationState;
    publicGeneration: string;
  }
): Promise<{ downloadURL: string }> {
  const {
    uploadId,
    expectedState,
    publicGeneration,
  } = input;

  if (
    !isValidProfileImageUploadId(uploadId) ||
    typeof publicGeneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(publicGeneration)
  ) {
    throw new Error(
      'INVALID_PROFILE_IMAGE_COMPLETION'
    );
  }

  const uploadRef = db
    .collection(PROFILE_IMAGE_UPLOADS_COLLECTION)
    .doc(uploadId);

  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(uploadRef);

    const record = validateProfileImageUploadRecord(
      snapshot,
      uploadId,
      binding
    );

    await assertProfileImageUploadAccount(
      transaction,
      db,
      binding,
      record.lifecycleFence
    );

    const data = snapshot.data()!;

    const state =
      validateProfileImageFinalizationState(
        data,
        record
      );

    if (
      state.claimId !== expectedState.claimId ||
      state.attemptCount !== expectedState.attemptCount ||
      state.claimedAt !== expectedState.claimedAt ||
      state.leaseExpiresAt !== expectedState.leaseExpiresAt ||
      state.stagingGeneration !==
        expectedState.stagingGeneration ||
      state.digest !== expectedState.digest ||
      state.targetTimestamp !==
        expectedState.targetTimestamp ||
      state.target.objectPath !==
        expectedState.target.objectPath ||
      state.target.downloadToken !==
        expectedState.target.downloadToken ||
      state.target.downloadURL !==
        expectedState.target.downloadURL
    ) {
      throw new Error(
        'PROFILE_IMAGE_FINALIZATION_CLAIM_LOST'
      );
    }

    if (record.status === 'completed') {
      if (
        data.publicGeneration !== publicGeneration ||
        !(data.completedAt instanceof Timestamp) ||
        data.completedAt.toMillis() < state.claimedAt ||
        data.completedAt.toMillis() >=
          state.leaseExpiresAt ||
        data.completedAt.toMillis() > record.updatedAt
      ) {
        throw new Error(
          'INVALID_PROFILE_IMAGE_COMPLETION'
        );
      }

      return {
        downloadURL: state.target.downloadURL,
      };
    }

    if (record.status !== 'finalizing') {
      throw new Error(
        'PROFILE_IMAGE_UPLOAD_NOT_FINALIZABLE'
      );
    }

    const now = Date.now();

    assertProfileImageFinalizationClaim(
      state,
      expectedState.claimId,
      now
    );

    if (now >= record.finalizeBefore) {
      throw new Error(
        'PROFILE_IMAGE_UPLOAD_EXPIRED'
      );
    }

    transaction.update(uploadRef, {
      status: 'completed',
      publicGeneration,
      completedAt: Timestamp.fromMillis(now),
      updatedAt: Timestamp.fromMillis(now),
    });

    return {
      downloadURL: state.target.downloadURL,
    };
  });
}
