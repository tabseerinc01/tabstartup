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
  type ValidatedProfileImageUploadRecord,
} from '@/services/profile-image-upload-record.service';

import {
  PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS,
  validateProfileImageFinalizationState,
  type ProfileImageFinalizationState,
} from '@/services/profile-image-upload-finalization-state.service';

export type ProfileImagePreflightResult =
  | {
      status: 'authorized';
      record: ValidatedProfileImageUploadRecord;
    }
  | {
      status: 'recoverable';
      record: ValidatedProfileImageUploadRecord;
      state: ProfileImageFinalizationState;
    }
  | {
      status: 'completed';
      record: ValidatedProfileImageUploadRecord;
      state: ProfileImageFinalizationState;
      generation: string;
    };

export async function inspectProfileImageFinalization(
  db: Firestore,
  binding: ProfileImageUploadAccountBinding,
  uploadId: string
): Promise<ProfileImagePreflightResult> {
  if (!isValidProfileImageUploadId(uploadId)) {
    throw new Error('INVALID_PROFILE_REQUEST');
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
    const now = Date.now();

    if (record.status === 'completed') {
      const state =
        validateProfileImageFinalizationState(
          data,
          record
        );

      if (
        typeof data.publicGeneration !== 'string' ||
        !/^[1-9][0-9]*$/.test(data.publicGeneration) ||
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
        status: 'completed',
        record,
        state,
        generation: data.publicGeneration,
      };
    }

    if (now >= record.finalizeBefore) {
      throw new Error('PROFILE_IMAGE_UPLOAD_EXPIRED');
    }

    if (record.status === 'authorized') {
      return {
        status: 'authorized',
        record,
      };
    }

    if (record.status !== 'finalizing') {
      throw new Error(
        'PROFILE_IMAGE_UPLOAD_NOT_FINALIZABLE'
      );
    }

    const state =
      validateProfileImageFinalizationState(
        data,
        record
      );

    if (now < state.leaseExpiresAt) {
      throw new Error(
        'PROFILE_IMAGE_FINALIZATION_IN_PROGRESS'
      );
    }

    if (
      state.attemptCount >=
      PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS
    ) {
      throw new Error(
        'PROFILE_IMAGE_FINALIZATION_ATTEMPTS_EXHAUSTED'
      );
    }

    return {
      status: 'recoverable',
      record,
      state,
    };
  }, { readOnly: true });
}
