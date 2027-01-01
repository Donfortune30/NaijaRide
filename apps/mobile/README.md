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

## Android test APK

The repository includes a GitHub Actions workflow at `.github/workflows/android-apk.yml`.

- It runs automatically when mobile app source or the workflow changes on `main`.
- It can also be started manually from the repository's **Actions → Android APK → Run workflow** page.
- The workflow generates the native Android project with Expo Prebuild, builds a debug-signed APK, and uploads it as the `naijaride-android-debug-apk` artifact for 14 days.
- Download the artifact from the successful workflow run, extract it, and install `app-debug.apk` on an Android test device. Allow installation from the source used to open the APK if Android asks.

This is an installable testing build, not a Play Store production release. A production release still needs a protected signing key, signed release build, device testing, and store compliance checks.

## Production readiness

Before public launch, disable the development bypass on the API and in the app build environment, configure live OTP delivery, and complete operational acceptance testing.
