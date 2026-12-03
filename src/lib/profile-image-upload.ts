import {
  PROFILE_IMAGE_MAX_BYTES,
} from '@/lib/profile-image-validation';

export const PROFILE_IMAGE_UPLOADS_COLLECTION =
  'profileImageUploads';

export const PROFILE_IMAGE_UPLOAD_RATE_LIMITS_COLLECTION =
  'profileImageUploadRateLimits';

export const PROFILE_IMAGE_UPLOAD_SCHEMA_VERSION = 1;

export const PROFILE_IMAGE_UPLOAD_POLICY = {
  maxBytes: PROFILE_IMAGE_MAX_BYTES,
  authorizationTtlMs: 5 * 60 * 1000,
  finalizationTtlMs: 15 * 60 * 1000,
  rateLimitWindowMs: 15 * 60 * 1000,
  maxUploadsPerWindow: 10,
  stagingPrefix: 'profile-image-staging',
} as const;

export type ProfileImageUploadStatus =
  | 'authorized'
  | 'finalizing'
  | 'completed'
  | 'rejected'
  | 'expired';

export type ProfileImageUploadMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp';

export interface ProfileImageUploadRequest {
  contentType: ProfileImageUploadMimeType;
  size: number;
}

export interface ProfileImageUploadAuthorization {
  uploadId: string;
  url: string;
  fields: Record<string, string>;
  expiresAt: number;
}

export interface ProfileImageUploadFinalization {
  uploadId: string;
  downloadURL: string;
}

export function isProfileImageUploadMimeType(
  value: unknown
): value is ProfileImageUploadMimeType {
  return value === 'image/jpeg'
    || value === 'image/png'
    || value === 'image/webp';
}

export function isValidProfileImageUploadId(
  value: unknown
): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{64}$/.test(value);
}
