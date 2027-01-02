# Google Maps integration

NaijaRide passenger home includes a native Google Maps surface with pickup, destination and current-location markers. It previews selected points and provides a Google Maps handoff for turn-by-turn navigation. The line between markers is a straight-line visual guide, not a road route or traffic-aware ETA.

## Build configuration

1. Create or select a Google Cloud project.
2. Enable **Maps SDK for Android** (and Maps SDK for iOS if Google Maps is required on iOS).
3. Create an API key and restrict it to Android application ID `com.naijaride.app` plus the build certificate SHA-1. Do not commit the key.
4. Add the Android key as a GitHub Actions repository secret named `GOOGLE_MAPS_API_KEY`. The Android APK workflow injects it through the Expo config plugin at native prebuild time and prints the APK signing SHA-1 in the Actions job summary for application-key restrictions. For an iOS Google Maps build, use a separate iOS-restricted key in `GOOGLE_MAPS_IOS_API_KEY`.
5. Rebuild the APK after adding or rotating the key. A key added after an APK is built is not retroactive.

When the secret is absent, the app shows a clear setup state and retains the external Google Maps handoff rather than showing a blank map.

## Billing and cost controls

Google Maps Platform requires an active Cloud Billing account for Maps SDK use, even when requests remain within a monthly no-cost usage cap. Usage beyond the applicable SKU cap is billable. Set quota limits and budget alerts before enabling the key. NaijaRide does not create a billing account or enable paid services automatically.

The current in-app line between pickup and destination is only a straight-line preview. Road-following route geometry, distance/ETA from Google Routes, traffic-aware routing and turn-by-turn in-app navigation are separate integrations and must be enabled only after their API and cost controls are configured.
