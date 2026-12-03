import 'server-only';

import { Timestamp } from 'firebase-admin/firestore';

import {
  buildProfileImageUploadTarget,
  type ProfileImageUploadTarget,
} from '@/services/profile-image-upload-target.service';

import type {
  ValidatedProfileImageUploadRecord,
} from '@/services/profile-image-upload-record.service';

export const PROFILE_IMAGE_FINALIZATION_LEASE_MS =
  2 * 60 * 1000;

export const PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS = 3;

export interface ProfileImageFinalizationState {
  claimId: string;
  attemptCount: number;
  claimedAt: number;
  leaseExpiresAt: number;
  targetTimestamp: number;
  target: ProfileImageUploadTarget;
  stagingGeneration: string;
  digest: string;
}

export function validateProfileImageFinalizationState(
  data: Record<string, unknown>,
  record: ValidatedProfileImageUploadRecord
): ProfileImageFinalizationState {
  if (
    record.status !== 'finalizing' &&
    record.status !== 'completed'
  ) {
    throw new Error(
      'INVALID_PROFILE_IMAGE_FINALIZATION_STATE'
    );
  }

  const {
    claimId,
    attemptCount,
    claimedAt,
    leaseExpiresAt,
    targetTimestamp,
    downloadToken,
    stagingGeneration,
    digest,
  } = data;

  if (
    typeof claimId !== 'string' ||
    !/^[0-9a-f]{64}$/.test(claimId) ||
    typeof attemptCount !== 'number' ||
    !Number.isSafeInteger(attemptCount) ||
    attemptCount < 1 ||
    attemptCount >
      PROFILE_IMAGE_FINALIZATION_MAX_ATTEMPTS ||
    !(claimedAt instanceof Timestamp) ||
    !(leaseExpiresAt instanceof Timestamp) ||
    typeof targetTimestamp !== 'number' ||
    !Number.isSafeInteger(targetTimestamp) ||
    typeof downloadToken !== 'string' ||
    typeof stagingGeneration !== 'string' ||
    !/^[1-9][0-9]*$/.test(stagingGeneration) ||
    typeof digest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(digest)
  ) {
    throw new Error(
      'INVALID_PROFILE_IMAGE_FINALIZATION_STATE'
    );
  }

  const claimedAtMs = claimedAt.toMillis();
  const leaseExpiresAtMs = leaseExpiresAt.toMillis();

  if (
    claimedAtMs < record.createdAt ||
    claimedAtMs >= record.finalizeBefore ||
    claimedAtMs > record.updatedAt ||
    targetTimestamp < record.createdAt ||
    targetTimestamp > claimedAtMs ||
    leaseExpiresAtMs <= claimedAtMs ||
    leaseExpiresAtMs > record.finalizeBefore ||
    leaseExpiresAtMs - claimedAtMs >
      PROFILE_IMAGE_FINALIZATION_LEASE_MS
  ) {
    throw new Error(
      'INVALID_PROFILE_IMAGE_FINALIZATION_STATE'
    );
  }

  const target = buildProfileImageUploadTarget(
    record.uid,
    record.contentType,
    targetTimestamp,
    downloadToken
  );

  return {
    claimId,
    attemptCount,
    claimedAt: claimedAtMs,
    leaseExpiresAt: leaseExpiresAtMs,
    targetTimestamp,
    target,
    stagingGeneration,
    digest,
  };
}

export function assertProfileImageFinalizationClaim(
  state: ProfileImageFinalizationState,
  expectedClaimId: string,
  nowMs: number
): void {
  if (state.claimId !== expectedClaimId) {
    throw new Error(
      'PROFILE_IMAGE_FINALIZATION_CLAIM_LOST'
    );
  }

  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < state.claimedAt ||
    nowMs >= state.leaseExpiresAt
  ) {
    throw new Error(
      'PROFILE_IMAGE_FINALIZATION_LEASE_EXPIRED'
    );
  }
}
