# Phone Verification Configuration

## Current release policy

- Phone number is required for new startup signup.
- Phone numbers are normalized to E.164.
- Email OTP is required for new account activation.
- SMS verification is disabled.
- Unverified phone numbers must not be treated as verified.
- Existing legacy accounts retain their existing access.

## Environment configuration

```env
PHONE_OTP_ENABLED=false
PHONE_OTP_REQUIRED_FOR_ACTIVATION=false
```

Do not enable either flag in the current release.

## Future provider integration

Before enabling SMS verification:

1. Select and integrate an approved SMS provider.
2. Implement the server-side provider adapter.
3. Configure provider credentials securely.
4. Configure PHONE_OTP_HMAC_SECRET using a secure
   random 32-byte value encoded as 64 hexadecimal characters.
5. Validate provider readiness and delivery behavior.
6. Complete security, rate-limit and regression testing.
7. Review legacy enrollment and phone-number change flows.
8. Obtain explicit approval before enabling production SMS.

Never expose provider credentials or OTP secrets to clients.

## OTP policy

- Six-digit OTP.
- Five-minute expiry.
- Sixty-second resend cooldown.
- Maximum five attempts per challenge.
- Account, phone and IP rate limits.
- Private server-controlled verification authority.

## Activation recovery

If mandatory SMS verification is later disabled,
pending accounts may recover through the authenticated
activation recovery endpoint after valid email verification.

Recovery does not mark the phone number as verified.

## Current limitations

- No production SMS provider is configured.
- Legacy phone enrollment is not implemented.
- Phone-number change and re-verification are not implemented.
- Production enablement requires separate approval and testing.
