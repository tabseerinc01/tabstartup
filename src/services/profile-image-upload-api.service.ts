import 'server-only';

import {
  profileApiResponse,
  profileApiError,
} from '@/services/professional-profile-api.service';

export function profileImageUploadApiError(error: unknown) {
  const code = error instanceof Error
    ? error.message
    : '';

  switch (code) {
    case 'INVALID_PROFILE_IMAGE_UPLOAD':
    case 'INVALID_PROFILE_IMAGE_SIZE':
    case 'INVALID_STAGING_IMAGE_METADATA':
    case 'INVALID_STAGING_IMAGE_SIZE':
    case 'INVALID_STAGING_IMAGE_CONTENT':
      return profileApiResponse({
        success: false,
        status: 'invalid_image',
      }, 400);

    case 'PROFILE_IMAGE_UPLOAD_NOT_FOUND':
    case 'PROFILE_IMAGE_PROMOTED_OBJECT_NOT_FOUND':
      return profileApiResponse({
        success: false,
        status: 'upload_not_found',
      }, 404);

    case 'PROFILE_IMAGE_UPLOAD_ACCOUNT_CHANGED':
      return profileApiResponse({
        success: false,
        status: 'account_changed',
      }, 403);

    case 'PROFILE_IMAGE_UPLOAD_EXPIRED':
      return profileApiResponse({
        success: false,
        status: 'upload_expired',
      }, 410);

    case 'PROFILE_IMAGE_FINALIZATION_IN_PROGRESS':
      return profileApiResponse({
        success: false,
        status: 'finalization_in_progress',
      }, 409);

    case 'PROFILE_IMAGE_FINALIZATION_CLAIM_LOST':
    case 'PROFILE_IMAGE_FINALIZATION_LEASE_EXPIRED':
      return profileApiResponse({
        success: false,
        status: 'finalization_retry_required',
      }, 409);

    case 'PROFILE_IMAGE_FINALIZATION_ATTEMPTS_EXHAUSTED':
    case 'PROFILE_IMAGE_UPLOAD_NOT_FINALIZABLE':
    case 'PROFILE_IMAGE_STAGING_CONTENT_CHANGED':
      return profileApiResponse({
        success: false,
        status: 'new_upload_required',
      }, 409);

    case 'PROFILE_IMAGE_UPLOAD_RATE_LIMITED':
    case 'PROFILE_IMAGE_UPLOAD_RATE_LIMIT_EXCEEDED':
      return profileApiResponse({
        success: false,
        status: 'rate_limited',
      }, 429);

    default:
      return profileApiError(error);
  }
}
