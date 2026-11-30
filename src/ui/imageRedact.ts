import { sha256Bytes } from '../core/canonical';
import { sniffImage } from '../core/input';
import type { ImageManifest } from '../core/types';

export interface Box { x: number; y: number; w: number; h: number }

/**
 * Burn masks into NEW pixels and re-encode. The result has no layers, no EXIF/metadata, and no
 * relationship to the original bytes. We always re-encode (even with zero boxes) so metadata is stripped.
 */
export async function flattenRedacted(src: Blob, boxes: Box[]): Promise<{ bytes: Uint8Array; manifest: ImageManifest }> {
  const bmp = await createImageBitmap(src, { imageOrientation: 'from-image' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d')!;
  g.drawImage(bmp, 0, 0);
  g.fillStyle = '#000';
  for (const b of boxes) g.fillRect(Math.floor(b.x), Math.floor(b.y), Math.ceil(b.w), Math.ceil(b.h));
  bmp.close();
  const out = await c.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await out.arrayBuffer());
  const h = sniffImage(bytes);
  if (!h) throw new Error('re-encode failed');
  return { bytes, manifest: { blob_id: 'blob_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12), content_sha256: await sha256Bytes(bytes), mime_type: 'image/png', width: h.width, height: h.height } };
}
