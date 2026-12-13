import type { ExpoConfig } from 'expo/config';

import brand from './brand.json';

// To rename the app, change `displayName` in brand.json. The bundle ID stays
// pharmacy-based (com.shreeshyampharmacy.app) so a rename never needs a new
// store listing.
const config: ExpoConfig = {
  name: brand.displayName,
  slug: 'shree-shyam-pharmacy',
  // Store version. Build numbers (iOS buildNumber, Android versionCode) are
  // kept by EAS (appVersionSource: remote) and go up on every production build.
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: brand.scheme,
  userInterfaceStyle: 'dark',
  ios: {
    bundleIdentifier: brand.bundleId,
    supportsTablet: false,
    infoPlist: {
      LSApplicationQueriesSchemes: ['upi', 'tez', 'phonepe', 'paytmmp'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: brand.bundleId,
    adaptiveIcon: {
      backgroundColor: brand.splashBackground,
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Nothing in the app records audio or needs broad storage access.
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'],
    // Firebase config for Android push (EAS file variable GOOGLE_SERVICES_JSON).
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: brand.splashBackground,
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
      },
    ],
    [
      'expo-notifications',
      {
        color: brand.primaryColor,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: `${brand.displayName} opens your photos so you can attach a prescription or save a medical report.`,
        cameraPermission: `${brand.displayName} uses the camera to photograph your prescription or a medical report.`,
        // No video recording, so don't ask for the microphone.
        microphonePermission: false,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: `${brand.displayName} uses your location to put the delivery pin on the map. It is only used while you add an address.`,
      },
    ],
    // Delivery-address map: Google Maps on Android needs a key
    // (GOOGLE_MAPS_ANDROID_KEY, Maps SDK for Android, restricted to this app).
    // iOS uses Apple Maps, which needs no key.
    [
      'react-native-maps',
      process.env.GOOGLE_MAPS_ANDROID_KEY ? { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_KEY } : {},
    ],
  ],
  // Push notifications need an EAS project (eas init). Its ID comes from the
  // environment so this file needs no edit: EAS_PROJECT_ID=<uuid>.
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
};

export default config;
