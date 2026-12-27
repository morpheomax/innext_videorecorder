import { t } from '../../i18n';
/** Grabs one frame of a video file as a PNG, at the source resolution. */
export async function grabVideoFrame(blob: Blob, time: number): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error(t('The video could not be read.')));
      video.src = url;
    });
    const target = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.001));
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(t('Seeking the video took too long.'))), 15_000);
      video.onseeked = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.currentTime = target;
    });
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error(t('The frame could not be saved.')))), 'image/png'));
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
