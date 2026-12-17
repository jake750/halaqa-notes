// Learn more: https://docs.expo.dev/guides/customizing-metro/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// lib0 (used by Yjs) maps `lib0/webcrypto` to isomorphic-webcrypto under the
// react-native condition. We polyfill crypto.getRandomValues with expo-crypto
// instead, so point that import at a tiny shim on native platforms.
const webcryptoShim = path.resolve(__dirname, 'src/lib/webcrypto-shim.js');

// lowlight's entry re-exports `all` (every highlight.js language, about 1 MB) next to
// `createLowlight`. Metro does not tree-shake, so point the import at the file that only
// defines createLowlight; the editor registers the few languages it ships.
const lowlightCore = path.join(path.dirname(require.resolve('lowlight')), 'lib', 'index.js');

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== 'web' && moduleName === 'lib0/webcrypto') {
    return { type: 'sourceFile', filePath: webcryptoShim };
  }
  if (moduleName === 'lowlight') {
    return { type: 'sourceFile', filePath: lowlightCore };
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
