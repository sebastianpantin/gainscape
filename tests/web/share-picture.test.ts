import { describe, expect, it, vi } from 'vitest';
import { canSharePicture, type PictureSharer, sharePicture } from '../../web/src/lib/platform/share-picture.ts';

const picture = new File(['png'], 'gainscape.png', { type: 'image/png' });

function rejecting(name: string): PictureSharer {
  return { canShare: () => true, share: () => Promise.reject(new DOMException('no', name)) };
}

describe('canSharePicture', () => {
  it('needs a browser that shares files, not only links', () => {
    expect(canSharePicture({ canShare: () => true, share: async () => undefined }, picture)).toBe(true);
    expect(canSharePicture({ canShare: () => false, share: async () => undefined }, picture)).toBe(false);
    expect(canSharePicture({ share: async () => undefined }, picture)).toBe(false);
    expect(canSharePicture({}, picture)).toBe(false);
  });
});

describe('sharePicture', () => {
  it('calls share with the one file before it returns, so the tap still counts', async () => {
    const share = vi.fn(async () => undefined);
    const download = vi.fn();
    const outcome = sharePicture({ canShare: () => true, share }, picture, download);
    expect(share).toHaveBeenCalledExactlyOnceWith({ files: [picture] });
    expect(await outcome).toBe('shared');
    expect(download).not.toHaveBeenCalled();
  });

  it('treats a closed share sheet as a choice, not a problem', async () => {
    const download = vi.fn();
    expect(await sharePicture(rejecting('AbortError'), picture, download)).toBe('cancelled');
    expect(await sharePicture(rejecting('InvalidStateError'), picture, download)).toBe('cancelled');
    expect(download).not.toHaveBeenCalled();
  });

  it('downloads the picture when files cannot be shared or the share sheet fails to open', async () => {
    const download = vi.fn();
    expect(await sharePicture({}, picture, download)).toBe('downloaded');
    expect(await sharePicture(rejecting('NotAllowedError'), picture, download)).toBe('downloaded');
    expect(download).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledWith(picture);
  });
});
