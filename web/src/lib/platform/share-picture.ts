export type PictureSharer = Partial<Pick<Navigator, 'share' | 'canShare'>>;

export type ShareOutcome = 'shared' | 'cancelled' | 'downloaded';

const CLOSED_SHEET_ERRORS = new Set(['AbortError', 'InvalidStateError']);
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

export function canSharePicture(sharer: PictureSharer, picture: File): boolean {
  return typeof sharer.share === 'function' && sharer.canShare?.({ files: [picture] }) === true;
}

export function downloadPicture(picture: File): void {
  const url = URL.createObjectURL(picture);
  const link = document.createElement('a');
  link.href = url;
  link.download = picture.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

export async function sharePicture(
  sharer: PictureSharer,
  picture: File,
  download: (picture: File) => void = downloadPicture,
): Promise<ShareOutcome> {
  if (canSharePicture(sharer, picture)) {
    try {
      await sharer.share?.({ files: [picture] });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && CLOSED_SHEET_ERRORS.has(error.name)) return 'cancelled';
    }
  }
  download(picture);
  return 'downloaded';
}
