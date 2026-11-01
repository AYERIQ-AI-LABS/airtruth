// Firebase Messaging fetches an FCM token from Google at first launch unless
// auto-init is off. With it off, the token is fetched only when the app asks
// for one, which it does once alerts are turned on (Task 19, D15). An explicit
// getToken still works.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const AUTO_INIT = 'firebase_messaging_auto_init_enabled';

/** @param {import('expo/config-plugins').AndroidConfig.Manifest.AndroidManifest} manifest */
function setAutoInitOff(manifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, AUTO_INIT, 'false');
  return manifest;
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withFcmAutoInitOff = (config) =>
  withAndroidManifest(config, (mod) => {
    mod.modResults = setAutoInitOff(mod.modResults);
    return mod;
  });

module.exports = withFcmAutoInitOff;
module.exports.setAutoInitOff = setAutoInitOff;
