module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "";
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY || "";
  const plugins = [...(config.plugins || [])];

  // Expo SDK 58 release builds enable R8 full-mode shrinking. react-native-maps
  // 1.29.11 pulls WorkManager 2.9.1 / Room 2.5.0, whose consumer rules do not
  // preserve the generated database and input-merger constructors. Without
  // these rules, WorkManager's AndroidX Startup initializer can crash the app
  // before React Native starts.
  plugins.push([
    "expo-build-properties",
    {
      android: {
        extraProguardRules:
          "-keep class * extends androidx.room.RoomDatabase { <init>(); }\\n" +
          "-keep class * extends androidx.work.InputMerger { <init>(); }"
      }
    }
  ]);

  if (androidGoogleMapsApiKey || iosGoogleMapsApiKey) {
    plugins.push(["react-native-maps", {
      ...(androidGoogleMapsApiKey ? { androidGoogleMapsApiKey } : {}),
      ...(iosGoogleMapsApiKey ? { iosGoogleMapsApiKey } : {})
    }]);
  }
  return { ...config, plugins, extra: { ...(config.extra || {}), googleMapsEnabled: Boolean(androidGoogleMapsApiKey || iosGoogleMapsApiKey) } };
};
