module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "";
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY || "";
  const plugins = [...(config.plugins || [])];

  // Preserve constructors removed by R8 full-mode in Expo SDK 58 release APKs.
  // react-native-maps 1.29.11 brings WorkManager 2.9.1 / Room 2.5.0, whose
  // consumer rules do not retain these generated constructors.
  plugins.push(["expo-build-properties", {
    android: {
      extraProguardRules: "-keep class * extends androidx.room.RoomDatabase { <init>(); }\n-keep class * extends androidx.work.InputMerger { <init>(); }"
    }
  }]);

  if (androidGoogleMapsApiKey || iosGoogleMapsApiKey) {
    plugins.push(["react-native-maps", {
      ...(androidGoogleMapsApiKey ? { androidGoogleMapsApiKey } : {}),
      ...(iosGoogleMapsApiKey ? { iosGoogleMapsApiKey } : {})
    }]);
  }
  return { ...config, plugins, extra: { ...(config.extra || {}), googleMapsEnabled: Boolean(androidGoogleMapsApiKey || iosGoogleMapsApiKey) } };
};
