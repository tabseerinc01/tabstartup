import 'server-only';

import { randomUUID } from 'node:crypto';

import {
  PROFILE_IMAGE_BUCKET,
  parseTrustedProfileImageReference,
} from '@/lib/profile-image-validation';

import {
  type ProfileImageUploadMimeType,
  isProfileImageUploadMimeType,
} from '@/lib/profile-image-upload';

import {
  isValidProfessionalProfileUid,
} from '@/lib/professional-profile-validation';

export interface ProfileImageUploadTarget {
  objectPath: string;
  downloadToken: string;
  downloadURL: string;
}

export function buildProfileImageUploadTarget(
  uid: string,
  contentType: ProfileImageUploadMimeType,
  timestamp: number,
  downloadToken: string
): ProfileImageUploadTarget {
  if (
    !isValidProfessionalProfileUid(uid) ||
    !isProfileImageUploadMimeType(contentType) ||
    !Number.isSafeInteger(timestamp) ||
    !/^[0-9]{13}$/.test(String(timestamp)) ||
    typeof downloadToken !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(downloadToken)
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD_TARGET');
  }

  const extension =
    contentType === 'image/png' ? 'png' :
    contentType === 'image/webp' ? 'webp' :
    'jpg';

  const objectPath =
    'profile-images/' +
    uid + '/' +
    String(timestamp) + '.' + extension;

  const downloadURL =
    'https://firebasestorage.googleapis.com/v0/b/' +
    PROFILE_IMAGE_BUCKET +
    '/o/' +
    encodeURIComponent(objectPath) +
    '?alt=media&token=' +
    encodeURIComponent(downloadToken);

  const reference =
    parseTrustedProfileImageReference(
      downloadURL,
      uid
    );

  if (
    !reference ||
    reference.bucket !== PROFILE_IMAGE_BUCKET ||
    reference.objectPath !== objectPath ||
    reference.downloadToken !== downloadToken
  ) {
    throw new Error('INVALID_PROFILE_IMAGE_UPLOAD_TARGET');
  }

  return {
    objectPath,
    downloadToken,
    downloadURL,
  };
}

export function createProfileImageUploadTarget(
  uid: string,
  contentType: ProfileImageUploadMimeType
): ProfileImageUploadTarget {
  return buildProfileImageUploadTarget(
    uid,
    contentType,
    Date.now(),
    randomUUID()
  );
}
