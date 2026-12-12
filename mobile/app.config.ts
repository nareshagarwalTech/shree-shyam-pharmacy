import type { ExpoConfig } from 'expo/config';

import brand from './brand.json';

// To rename the app, change `displayName` in brand.json. The bundle ID stays
// pharmacy-based (com.shreeshyampharmacy.app) so a rename never needs a new
// store listing.
const config: ExpoConfig = {
  name: brand.displayName,
  slug: 'shree-shyam-pharmacy',
  version: '0.1.0',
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
        photosPermission: `${brand.displayName} needs your photos so you can attach a prescription to your order.`,
        cameraPermission: `${brand.displayName} uses the camera to photograph your prescription.`,
      },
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
