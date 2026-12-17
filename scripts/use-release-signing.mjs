// Adds a "release" signing config to the prebuilt android/app/build.gradle and uses it
// for release builds. Values come from gradle.properties (written in CI from secrets).
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
let gradle = readFileSync(file, 'utf8');
const config = `
        release {
            storeFile file(HALAQA_STORE_FILE)
            storePassword HALAQA_STORE_PASSWORD
            keyAlias HALAQA_KEY_ALIAS
            keyPassword HALAQA_KEY_PASSWORD
        }`;
if (!gradle.includes('HALAQA_STORE_FILE')) {
  const anchor = /signingConfigs\s*\{/;
  if (!anchor.test(gradle)) throw new Error('signingConfigs block not found');
  gradle = gradle.replace(anchor, (m) => m + config);
  const before = gradle;
  gradle = gradle.replace(/(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/s, '$1signingConfig signingConfigs.release');
  if (before === gradle) throw new Error('release buildType signingConfig not found');
}
writeFileSync(file, gradle);
console.log('release signing enabled');
