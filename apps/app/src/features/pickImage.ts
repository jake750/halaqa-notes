import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/**
 * Pick an image and shrink it before it goes into the shared document: images live
 * inside the CRDT, so they are capped at 1200 px and re-encoded as JPEG (~100-200 KB).
 */
export async function pickImageAsDataUrl(): Promise<{ dataUrl: string; alt: string } | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const context = ImageManipulator.manipulate(asset.uri);
  if ((asset.width ?? 0) > 1200) context.resize({ width: 1200 });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.72, format: SaveFormat.JPEG, base64: true });
  if (!saved.base64) return null;
  return { dataUrl: `data:image/jpeg;base64,${saved.base64}`, alt: asset.fileName ?? '' };
}
