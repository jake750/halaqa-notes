import { describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Plugin } from '@tiptap/pm/state';
import { imageFiles, pastedPictures } from '../src/editor/image-files';

const picture = { type: 'image/png', name: 'a.png' } as File;

function drop(view: object, files: File[]) {
  const extension = imageFiles(() => {});
  const [plugin] = extension.config.addProseMirrorPlugins!.call({ editor: { utils: { createMappablePosition: () => ({}) }, on() {}, off() {} } as unknown as Editor } as never) as Plugin[];
  const event = { dataTransfer: { files }, preventDefault: vi.fn(), clientX: 0, clientY: 0 };
  const taken = plugin!.props.handleDrop!.call(plugin!, { editable: true, dragging: null, posAtCoords: () => ({ pos: 1 }), state: {}, ...view } as never, event as never, null as never, false);
  return { taken, prevented: event.preventDefault.mock.calls.length > 0 };
}

describe('dropping on a note', () => {
  it('a picture dragged inside the note is left to the editor, which moves it', () => {
    expect(drop({ dragging: { move: true } }, [picture])).toEqual({ taken: false, prevented: false });
  });

  it('a file from outside never reaches the browser, which would open it over the app', () => {
    expect(drop({}, [{ type: 'application/pdf', name: 'x.pdf' } as File])).toEqual({ taken: true, prevented: true });
    expect(drop({ editable: false }, [picture])).toEqual({ taken: true, prevented: true });
    expect(drop({}, [])).toEqual({ taken: false, prevented: false });
  });
});

describe('pasting', () => {
  it('takes the picture unless there is text beside it', () => {
    const data = (text: string) => ({ files: [picture] as unknown as FileList, getData: () => text });
    expect(pastedPictures(data(''))).toEqual([picture]);
    expect(pastedPictures(data('A table'))).toEqual([]);
    expect(pastedPictures(null)).toEqual([]);
  });
});
