// Learn more: https://docs.expo.dev/guides/customizing-metro/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// lib0 (used by Yjs) maps `lib0/webcrypto` to isomorphic-webcrypto under the
// react-native condition. We polyfill crypto.getRandomValues with expo-crypto
// instead, so point that import at a tiny shim on native platforms.
const webcryptoShim = path.resolve(__dirname, 'src/lib/webcrypto-shim.js');
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== 'web' && moduleName === 'lib0/webcrypto') {
    return { type: 'sourceFile', filePath: webcryptoShim };
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
