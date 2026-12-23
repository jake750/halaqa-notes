import { Extension, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { fitWithin, MAX_IMAGE_LENGTH, mayBeSeeThrough } from '../lib/image-size';

const isPicture = (file: File) => file.type.startsWith('image/');

/**
 * The pictures of a paste, when the picture is what was copied. Word and Excel put a picture
 * of the text next to the text itself: there the text is what the person wants.
 */
export function pastedPictures(data: Pick<DataTransfer, 'files' | 'getData'> | null): File[] {
  if (!data || data.getData('text/plain').trim()) return [];
  return [...data.files].filter(isPicture);
}

/** A picture file as it is stored in a note: at most 1200 px, about 100-200 KB (like pickImage.ts does for the picker). */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = fitWithin(bitmap.width, bitmap.height);
  const scale = !size ? 1 : 'width' in size ? size.width / bitmap.width : size.height / bitmap.height;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d')!;
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // Safari can't write WebP and gives a PNG instead.
  const url = mayBeSeeThrough(file.type) ? canvas.toDataURL('image/webp', 0.82) : canvas.toDataURL('image/jpeg', 0.72);
  if (url.length <= MAX_IMAGE_LENGTH) return url;
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.55);
}

/** Puts the pictures in the note where they were dropped or pasted, even if someone types above meanwhile. */
async function addPictures(editor: Editor, files: File[], at: number, onFailed: () => void): Promise<void> {
  let place = editor.utils.createMappablePosition(at);
  const follow = ({ transaction }: { transaction: Parameters<typeof editor.utils.getUpdatedPosition>[1] }) => {
    place = editor.utils.getUpdatedPosition(place, transaction).position;
  };
  editor.on('transaction', follow);
  try {
    for (const file of files) {
      const src = await shrink(file);
      if (editor.isDestroyed) return;
      editor.commands.insertContentAt(place.position, { type: 'image', attrs: { src, alt: file.name } });
    }
  } catch (e) {
    console.warn('[halaqa] could not add a picture', e);
    onFailed();
  } finally {
    editor.off('transaction', follow);
  }
}

/** Pasting a screenshot or dropping a picture adds it to the note. Without this a dropped file replaced the whole app in the tab. */
export function imageFiles(onFailed: () => void): Extension {
  return Extension.create({
    name: 'imageFiles',
    addProseMirrorPlugins() {
      const { editor } = this;
      return [
        new Plugin({
          props: {
            handlePaste(view, event) {
              const files = view.editable ? pastedPictures(event.clipboardData) : [];
              if (files.length === 0) return false;
              void addPictures(editor, files, view.state.selection.to, onFailed);
              return true;
            },
            handleDrop(view, event) {
              // Chrome attaches a file to a picture dragged from the note itself. That one is being moved, not added.
              if (view.dragging) return false;
              const dropped = [...(event.dataTransfer?.files ?? [])];
              if (dropped.length === 0) return false;
              event.preventDefault();
              const files = view.editable ? dropped.filter(isPicture) : [];
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to;
              if (files.length > 0) void addPictures(editor, files, at, onFailed);
              return true;
            },
          },
        }),
      ];
    },
  });
}
