module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY || "";
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY || "";
  const plugins = [...(config.plugins || [])];
  if (androidGoogleMapsApiKey || iosGoogleMapsApiKey) {
    plugins.push(["react-native-maps", {
      ...(androidGoogleMapsApiKey ? { androidGoogleMapsApiKey } : {}),
      ...(iosGoogleMapsApiKey ? { iosGoogleMapsApiKey } : {})
    }]);
  }
  return { ...config, plugins, extra: { ...(config.extra || {}), googleMapsEnabled: Boolean(androidGoogleMapsApiKey || iosGoogleMapsApiKey) } };
};
