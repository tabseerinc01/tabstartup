import 'server-only';

import {
  assertPhoneOtpOperational,
} from '@/services/phone/phone-otp-provider.service';

import type {
  AccountActivationPolicy,
} from '@/lib/account-activation';

export function getAccountActivationPolicy():
  AccountActivationPolicy {

  const phoneVerificationEnabled =
    process.env.PHONE_OTP_ENABLED === 'true';

  const phoneVerificationRequired =
    process.env.PHONE_OTP_REQUIRED_FOR_ACTIVATION === 'true';

  if (
    phoneVerificationRequired &&
    !phoneVerificationEnabled
  ) {
    throw new Error(
      'INVALID_PHONE_VERIFICATION_POLICY'
    );
  }

  if (phoneVerificationEnabled) {
    assertPhoneOtpOperational();
  }

  return {
    emailVerificationRequired: true,
    phoneVerificationEnabled,
    phoneVerificationRequired,
  };
}
