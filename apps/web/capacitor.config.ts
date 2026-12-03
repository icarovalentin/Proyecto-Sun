import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kodaapps.sun',
  appName: 'Sun',
  webDir: 'dist',
  android: {
    backgroundColor: '#1D1B2C',
    // Auth callbacks carry one-time codes across the native bridge.
    loggingBehavior: 'none',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
