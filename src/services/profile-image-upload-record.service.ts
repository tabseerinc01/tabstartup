import 'server-only';

import {
  Timestamp,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';

import {
  PROFILE_IMAGE_BUCKET,
} from '@/lib/profile-image-validation';

import {
  PROFILE_IMAGE_UPLOAD_POLICY,
  PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION,
  PROFILE_IMAGE_UPLOADS_COLLECTION,
  isValidProfileImageUploadId,
  isProfileImageUploadMimeType,
  type ProfileImageUploadMimeType,
  type ProfileImageUploadStatus,
} from '@/lib/profile-image-upload';

import type {
  ProfileImageUploadAccountBinding,
} from '@/services/profile-image-upload-account-guard.service';

export interface ValidatedProfileImageUploadRecord {
  uploadId: string;
  uid: string;
  lifecycleFence: string;
  stagingPath: string;
  contentType: ProfileImageUploadMimeType;
  size: number;
  status: ProfileImageUploadStatus;
  createdAt: number;
  expiresAt: number;
  finalizeBefore: number;
  updatedAt: number;
}

export function validateProfileImageUploadRecord(
  snapshot: DocumentSnapshot,
  uploadId: string,
  binding: ProfileImageUploadAccountBinding
): ValidatedProfileImageUploadRecord {
  if (
    !isValidProfileImageUploadId(uploadId) ||
    snapshot.id !== uploadId ||
    snapshot.ref.path !==
      PROFILE_IMAGE_UPLOADS_COLLECTION + '/' + uploadId ||
    !snapshot.exists
  ) {
    throw new Error('PROFILE_IMAGE_UPLOAD_NOT_FOUND');
  }

  const data = snapshot.data()!;

  if (
    data.uid !== binding.uid ||
    data.email !== binding.email ||
    data.authCreationTime !== binding.authCreationTime
  ) {
    throw new Error('PROFILE_IMAGE_UPLOAD_NOT_FOUND');
  }

  const stagingPath = [
    PROFILE_IMAGE_UPLOAD_POLICY.stagingPrefix,
    binding.uid,
    uploadId,
  ].join('/');

  if (
    data.schemaVersion !==
      PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION ||
    data.uploadId !== uploadId ||
    data.bucket !== PROFILE_IMAGE_BUCKET ||
    data.stagingPath !== stagingPath ||
    typeof data.lifecycleFence !== 'string' ||
    (
      data.lifecycleFence !== 'missing' &&
      !/^[1-9][0-9]*:[0-9]{9}$/.test(data.lifecycleFence)
    ) ||
    !isProfileImageUploadMimeType(data.contentType) ||
    typeof data.size !== 'number' ||
    !Number.isSafeInteger(data.size) ||
    data.size <= 0 ||
    data.size > PROFILE_IMAGE_UPLOAD_POLICY.maxBytes ||
    ![
      'authorized',
      'finalizing',
      'completed',
      'rejected',
      'expired',
    ].includes(data.status)
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD_RECORD');
  }

  if (
    !(data.createdAt instanceof Timestamp) ||
    !(data.updatedAt instanceof Timestamp) ||
    !(data.expiresAt instanceof Timestamp) ||
    !(data.finalizeBefore instanceof Timestamp)
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD_RECORD');
  }

  const createdAt = data.createdAt.toMillis();
  const updatedAt = data.updatedAt.toMillis();
  const expiresAt = data.expiresAt.toMillis();
  const finalizeBefore = data.finalizeBefore.toMillis();

  const now = Date.now();

  if (
    createdAt <= 0 ||
    createdAt < binding.authCreationTime ||
    createdAt > now ||
    updatedAt < createdAt ||
    updatedAt > now ||
    expiresAt - createdAt !==
      PROFILE_IMAGE_UPLOAD_POLICY.authorizationTtlMs ||
    finalizeBefore - createdAt !==
      PROFILE_IMAGE_UPLOAD_POLICY.finalizationTtlMs ||
    finalizeBefore <= expiresAt
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD_RECORD');
  }

  return {
    uploadId,
    uid: binding.uid,
    lifecycleFence: data.lifecycleFence,
    stagingPath,
    contentType: data.contentType,
    size: data.size,
    status: data.status,
    createdAt,
    expiresAt,
    finalizeBefore,
    updatedAt,
  };
}
