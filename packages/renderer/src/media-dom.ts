import { mapFileKind } from './media';

/** Natural size of an image, GIF or video (first frame), loaded from `url`. DOM only. */
export async function measureMedia(
  url: string,
  fileName: string,
): Promise<{ width: number; height: number }> {
  const kind = mapFileKind(fileName);
  if (kind === 'video') {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'metadata';
    v.src = url;
    await new Promise<void>((resolve, reject) => {
      v.onloadedmetadata = () => resolve();
      v.onerror = () =>
        reject(
          new Error(
            v.error?.code === 4
              ? 'this video format or codec is not supported'
              : 'could not read the video',
          ),
        );
    });
    const size = { width: v.videoWidth, height: v.videoHeight };
    v.removeAttribute('src');
    v.load();
    return size;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
}
