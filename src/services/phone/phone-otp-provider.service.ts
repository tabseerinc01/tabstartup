import 'server-only';

export interface PhoneOtpDeliveryRequest {
  phoneNumber: string;
  code: string;
  challengeId: string;
}

export interface PhoneOtpDeliveryResult {
  providerMessageId: string;
}

export interface PhoneOtpProvider {
  readonly name: string;

  sendOtp(
    request: PhoneOtpDeliveryRequest
  ): Promise<PhoneOtpDeliveryResult>;
}

export function isPhoneOtpProviderConfigured(): boolean {
  // No SMS provider has been integrated yet.
  return false;
}

export function getPhoneOtpProvider(): PhoneOtpProvider {
  if (process.env.PHONE_OTP_ENABLED !== 'true') {
    throw new Error('PHONE_OTP_DISABLED');
  }

  // Fail closed until a real provider adapter is installed.
  throw new Error('PHONE_OTP_PROVIDER_NOT_CONFIGURED');
}

export function assertPhoneOtpOperational(): void {
  if (process.env.PHONE_OTP_ENABLED !== 'true') {
    throw new Error('PHONE_OTP_DISABLED');
  }

  if (!isPhoneOtpProviderConfigured()) {
    throw new Error('PHONE_OTP_PROVIDER_NOT_CONFIGURED');
  }

  if (
    !/^[0-9a-fA-F]{64}$/.test(
      process.env.PHONE_OTP_HMAC_SECRET || ''
    )
  ) {
    throw new Error('PHONE_OTP_SECRET_NOT_CONFIGURED');
  }
}
