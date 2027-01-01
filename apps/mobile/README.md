# NaijaRide Mobile

Cross-platform passenger, driver, and haulier app built with React Native and Expo SDK 58.

## Development

From the repository root:

```bash
npm install
npm run start --workspace @naijaride/mobile
```

Use Expo Go or a development build to open the app on Android or iOS. Android is the first release target.

## Configuration

Copy `.env.example` to `.env` and set:

- `EXPO_PUBLIC_NAIJARIDE_API_URL`: the public NaijaRide API base URL.
- `EXPO_PUBLIC_NAIJARIDE_DEV_AUTH_BYPASS`: `true` only for controlled development environments where the API's `NAIJARIDE_DEV_AUTH_BYPASS` is also enabled. Keep it `false` for public releases.

Never put database credentials, Supabase service-role keys, JWT signing secrets, or provider keys in this app. Mobile builds are public clients.

## Included flows

- Passenger, driver, and haulier account creation with Nigerian phone normalization and OTP verification.
- Explicit development-only OTP bypass switch.
- Passenger ride and haulage requests, Nigerian location lookup, and request history.
- Driver/haulier vehicle registration, approval-aware job access, job acceptance, and trip status updates.
- Secure local persistence for the user access token.

## Release

Use EAS Build for signed Android AAB/APK and iOS builds. Store credentials and signing material in EAS, not in source control. Before public launch, disable the development bypass on the API and in the app build environment, and complete live OTP delivery and operational acceptance testing.
