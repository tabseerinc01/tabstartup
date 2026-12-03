import 'server-only';

import { getFirebaseAdmin } from '@/firebase/admin';

import {
  isValidProfileImageUploadId,
  type ProfileImageUploadFinalization,
} from '@/lib/profile-image-upload';

import {
  requirePortalAccess,
} from '@/services/account-authorization.service';

import {
  type ProfileImageUploadAccountBinding,
} from '@/services/profile-image-upload-account-guard.service';

import {
  inspectProfileImageFinalization,
} from '@/services/profile-image-upload-preflight.service';

import {
  readValidatedStagingImage,
} from '@/services/profile-image-staging-reader.service';

import {
  claimProfileImageFinalization,
} from '@/services/profile-image-upload-claim.service';

import {
  calculateProfileImageDigest,
  promoteValidatedProfileImage,
} from '@/services/profile-image-upload-promotion.service';

import {
  verifyPromotedProfileImageObject,
} from '@/services/profile-image-upload-completed-object.service';

import {
  completeProfileImageFinalization,
} from '@/services/profile-image-upload-completion.service';

import {
  assertProfileImageFinalizationClaim,
} from '@/services/profile-image-upload-finalization-state.service';

async function authenticateUploadAccount(
  idToken: string,
  expected?: ProfileImageUploadAccountBinding
): Promise<ProfileImageUploadAccountBinding> {
  const account = await requirePortalAccess(
    idToken,
    'startup'
  );

  const { adminAuth } = getFirebaseAdmin();

  const authUser = await adminAuth.getUser(account.uid);

  const authCreationTime = Date.parse(
    authUser.metadata.creationTime
  );

  if (
    authUser.disabled ||
    authUser.uid !== account.uid ||
    !authUser.email ||
    !Number.isSafeInteger(authCreationTime) ||
    authCreationTime <= 0
  ) {
    throw new Error('ACCOUNT_NOT_ACTIVE');
  }

  const binding = {
    uid: authUser.uid,
    email: authUser.email,
    authCreationTime,
  };

  if (
    expected &&
    (
      expected.uid !== binding.uid ||
      expected.email !== binding.email ||
      expected.authCreationTime !==
        binding.authCreationTime
    )
  ) {
    throw new Error(
      'PROFILE_IMAGE_UPLOAD_ACCOUNT_CHANGED'
    );
  }

  return binding;
}

export async function finalizeProfileImageUpload(
  idToken: string,
  uploadId: string
): Promise<ProfileImageUploadFinalization> {
  if (!isValidProfileImageUploadId(uploadId)) {
    throw new Error('INVALID_PROFILE_REQUEST');
  }

  const binding = await authenticateUploadAccount(idToken);
  const { adminDb } = getFirebaseAdmin();

  const preflight = await inspectProfileImageFinalization(
    adminDb,
    binding,
    uploadId
  );

  const { record } = preflight;

  if (preflight.status === 'completed') {
    await verifyPromotedProfileImageObject(
      record,
      preflight.state,
      preflight.generation
    );

    await authenticateUploadAccount(idToken, binding);

    const result = await completeProfileImageFinalization(
      adminDb,
      binding,
      {
        uploadId,
        expectedState: preflight.state,
        publicGeneration: preflight.generation,
      }
    );

    return { uploadId, ...result };
  }

  let bytes: Buffer | undefined;
  let stagingGeneration: string;
  let digest: string;
  let recoveredGeneration: string | undefined;

  if (preflight.status === 'recoverable') {
    stagingGeneration = preflight.state.stagingGeneration;
    digest = preflight.state.digest;

    try {
      recoveredGeneration =
        await verifyPromotedProfileImageObject(
          record,
          preflight.state
        );
    } catch (error: unknown) {
      if (
        !(error instanceof Error) ||
        error.message !==
          'PROFILE_IMAGE_PROMOTED_OBJECT_NOT_FOUND'
      ) {
        throw error;
      }
    }

    if (!recoveredGeneration) {
      const staging = await readValidatedStagingImage({
        uid: binding.uid,
        uploadId,
        contentType: record.contentType,
        size: record.size,
        expectedGeneration: stagingGeneration,
      });

      bytes = staging.bytes;

      if (
        staging.generation !== stagingGeneration ||
        calculateProfileImageDigest(bytes) !== digest
      ) {
        throw new Error(
          'PROFILE_IMAGE_STAGING_CONTENT_CHANGED'
        );
      }
    }
  } else {
    const staging = await readValidatedStagingImage({
      uid: binding.uid,
      uploadId,
      contentType: record.contentType,
      size: record.size,
    });

    bytes = staging.bytes;
    stagingGeneration = staging.generation;
    digest = calculateProfileImageDigest(bytes);
  }

  await authenticateUploadAccount(idToken, binding);

  const claim = await claimProfileImageFinalization(
    adminDb,
    binding,
    {
      uploadId,
      stagingGeneration,
      digest,
      size: record.size,
    }
  );

  let publicGeneration: string;

  if (claim.status === 'completed') {
    publicGeneration =
      await verifyPromotedProfileImageObject(
        { ...record, status: 'completed' },
        claim.state,
        claim.generation
      );
  } else {
    await authenticateUploadAccount(idToken, binding);

    assertProfileImageFinalizationClaim(
      claim.state,
      claim.state.claimId,
      Date.now()
    );

    if (recoveredGeneration) {
      publicGeneration =
        await verifyPromotedProfileImageObject(
          { ...record, status: 'finalizing' },
          claim.state,
          recoveredGeneration
        );
    } else {
      if (!bytes) {
        throw new Error(
          'PROFILE_IMAGE_STAGING_CONTENT_REQUIRED'
        );
      }

      const promoted = await promoteValidatedProfileImage({
        uid: binding.uid,
        uploadId,
        contentType: record.contentType,
        bytes,
        expectedDigest: claim.state.digest,
        target: claim.state.target,
      });

      publicGeneration = promoted.generation;
    }
  }

  await authenticateUploadAccount(idToken, binding);

  const result = await completeProfileImageFinalization(
    adminDb,
    binding,
    {
      uploadId,
      expectedState: claim.state,
      publicGeneration,
    }
  );

  return { uploadId, ...result };
}
