import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { fitWithin, MAX_IMAGE_LENGTH, mayBeSeeThrough } from '../lib/image-size';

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
  const seeThrough = mayBeSeeThrough(asset.mimeType ?? asset.fileName ?? '');
  // Safari can't write WebP.
  let dataUrl = seeThrough ? await encode(SaveFormat.WEBP, 0.82).catch(() => encode(SaveFormat.PNG, 1)) : await encode(SaveFormat.JPEG, 0.72);
  if (dataUrl.length > MAX_IMAGE_LENGTH) dataUrl = await encode(SaveFormat.JPEG, 0.55);
  return { dataUrl, alt: asset.fileName ?? '' };
}
