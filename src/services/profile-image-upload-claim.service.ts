import 'server-only';

import { randomBytes, randomUUID } from 'node:crypto';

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
  buildProfileImageUploadTarget,
} from '@/services/profile-image-upload-target.service';

import {
  PROFILE_IMAGE_FINALIZATION_LEASE_MS,
  PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS,
  validateProfileImageFinalizationState,
  type ProfileImageFinalizationState,
} from '@/services/profile-image-upload-finalization-state.service';

export type ProfileImageClaimResult =
  | {
      status: 'claimed';
      state: ProfileImageFinalizationState;
    }
  | {
      status: 'completed';
      state: ProfileImageFinalizationState;
      generation: string;
    };

export async function claimProfileImageFinalization(
  db: Firestore,
  binding: ProfileImageUploadAccountBinding,
  input: {
    uploadId: string;
    stagingGeneration: string;
    digest: string;
    size: number;
  }
): Promise<ProfileImageClaimResult> {
  const {
    uploadId,
    stagingGeneration,
    digest,
    size,
  } = input;

  if (
    !isValidProfileImageUploadId(uploadId) ||
    typeof stagingGeneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(stagingGeneration) ||
    typeof digest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(digest) ||
    !Number.isSafeInteger(size) ||
    size <= 0
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_CLAIM');
  }

  const claimId = randomBytes(32).toString('hex');
  const newDownloadToken = randomUUID();

  const uploadRef = db
    .collection(PROFILE_IMAGE_UPLOADS_COLLECTION)
    .doc(uploadId);

  return db.runTransaction(
    async transaction => {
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

      if (record.size !== size) {
        throw new Error('INVALID_PROFILE_IMAGE_SIZE');
      }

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
          data.completedAt.toMillis() >= state.leaseExpiresAt ||
          data.completedAt.toMillis() > record.updatedAt
        ) {
          throw new Error(
            'INVALID_PROFILE_IMAGE_COMPLETION'
          );
        }

        return {
          status: 'completed',
          state,
          generation: data.publicGeneration,
        };
      }

      if (now >= record.finalizeBefore) {
        throw new Error('PROFILE_IMAGE_UPLOAD_EXPIRED');
      }

      if (
        record.status !== 'authorized' &&
        record.status !== 'finalizing'
      ) {
        throw new Error(
          'PROFILE_IMAGE_UPLOAD_NOT_FINALIZABLE'
        );
      }

      let attemptCount = 1;
      let targetTimestamp = now;
      let downloadToken: string = newDownloadToken;

      if (record.status === 'finalizing') {
        const previous =
          validateProfileImageFinalizationState(
            data,
            record
          );

        if (now < previous.leaseExpiresAt) {
          throw new Error(
            'PROFILE_IMAGE_FINALIZATION_IN_PROGRESS'
          );
        }

        if (
          previous.attemptCount >=
          PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS
        ) {
          throw new Error(
            'PROFILE_IMAGE_FINALIZATION_ATTEMPTS_EXHAUSTED'
          );
        }

        if (
          previous.stagingGeneration !== stagingGeneration ||
          previous.digest !== digest
        ) {
          throw new Error(
            'PROFILE_IMAGE_STAGING_CONTENT_CHANGED'
          );
        }

        attemptCount = previous.attemptCount + 1;
        targetTimestamp = previous.targetTimestamp;
        downloadToken = previous.target.downloadToken;
      }

      const leaseExpiresAt = Math.min(
        now + PROFILE_IMAGE_FINALIZATION_LEASE_MS,
        record.finalizeBefore
      );

      const target = buildProfileImageUploadTarget(
        binding.uid,
        record.contentType,
        targetTimestamp,
        downloadToken
      );

      transaction.update(uploadRef, {
        status: 'finalizing',
        claimId,
        attemptCount,

        claimedAt: Timestamp.fromMillis(now),
        leaseExpiresAt:
          Timestamp.fromMillis(leaseExpiresAt),

        targetTimestamp,
        downloadToken,
        stagingGeneration,
        digest,

        updatedAt: Timestamp.fromMillis(now),
      });

      return {
        status: 'claimed',

        state: {
          claimId,
          attemptCount,
          claimedAt: now,
          leaseExpiresAt,
          targetTimestamp,
          target,
          stagingGeneration,
          digest,
        },
      };
    }
  );
}
