import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/** Longest side of a picture in a note. */
const MAX_SIDE = 1200;
/** Base64 characters: past this a single picture would weigh on every member's phone for good. */
const MAX_LENGTH = 1_400_000;

/** How to shrink a picture, or null when it already fits. Tall screenshots count too, not only wide ones. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/**
 * Pick an image and shrink it before it goes into the shared document: images live inside the
 * CRDT, so they are capped at 1200 px and re-encoded (about 100-200 KB). Photos become JPEG;
 * formats that can be see-through become WebP, because JPEG would paint their background black.
 */
export async function pickImageAsDataUrl(): Promise<{ dataUrl: string; alt: string } | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const context = ImageManipulator.manipulate(asset.uri);
  const size = fitWithin(asset.width ?? 0, asset.height ?? 0);
  if (size) context.resize(size);
  const image = await context.renderAsync();
  const encode = async (format: SaveFormat, compress: number) => {
    const saved = await image.saveAsync({ compress, format, base64: true });
    if (!saved.base64) throw new Error('The image came back empty');
    return `data:image/${format};base64,${saved.base64}`;
  };
  const seeThrough = /png|webp|gif/i.test(asset.mimeType ?? asset.fileName ?? '');
  // Safari can't write WebP.
  let dataUrl = seeThrough ? await encode(SaveFormat.WEBP, 0.82).catch(() => encode(SaveFormat.PNG, 1)) : await encode(SaveFormat.JPEG, 0.72);
  if (dataUrl.length > MAX_LENGTH) dataUrl = await encode(SaveFormat.JPEG, 0.55);
  return { dataUrl, alt: asset.fileName ?? '' };
}
