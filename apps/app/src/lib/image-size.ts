/** Longest side of a picture in a note. */
const MAX_SIDE = 1200;
/** Base64 characters: past this a single picture would weigh on every member's phone for good. */
export const MAX_IMAGE_LENGTH = 1_400_000;

/** How to shrink a picture, or null when it already fits. Tall screenshots count too, not only wide ones. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/** Formats that can be see-through: as JPEG their background would turn black. */
export const mayBeSeeThrough = (typeOrName: string): boolean => /png|webp|gif/i.test(typeOrName);
