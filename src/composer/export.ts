import { Platform } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { placeGarment, resolveGarmentUri, type ExportInput, type ExportOutput } from './compose';
import { outputSize, type Size } from './geometry';
import { log } from '@/log';

// Platform export. Web composites body+garment via canvas drawImage; native
// degrades to the garment image itself (expo-image-manipulator in SDK 57 has no
// two-image compose action — see decision D21.3). The garment placement
// (contain-fit, scale, rotate) comes from the shared geometry module through
// `placeGarment` in compose.ts — the same contain-fit the studio preview uses.

// Load a DOM Image from a URI. Rejects on failure; callers degrade gracefully.
function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new (window.Image as typeof HTMLImageElement)();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`img load failed: ${src.slice(0, 80)}`));
        img.src = src;
    });
}

// Web: a real canvas composite using drawImage so the output is a visible JPEG.
async function compositeOnWeb(input: ExportInput, w: number, h: number): Promise<ExportOutput> {
    try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return { kind: 'composite', outputPath: '', error: 'no 2d context' };
        ctx.imageSmoothingEnabled = true;

        // Body layer: contain-fit. Falls back to a light-grey fill when the body
        // URI is the 'sample://body' sentinel (no photo picked yet) or unreachable.
        const bodyUri = input.bodyUri;
        const isRealUri = !!bodyUri && !bodyUri.startsWith('sample://');
        if (isRealUri) {
            try {
                const img = await loadImage(bodyUri);
                const scale = Math.min(w / img.width, h / img.height);
                const bw = img.width * scale;
                const bh = img.height * scale;
                ctx.drawImage(img, (w - bw) / 2, (h - bh) / 2, bw, bh);
            } catch (e) {
              log.warn('export', 'body image failed to load, compositing on grey', e);
              ctx.fillStyle = '#f0f0f0';
              ctx.fillRect(0, 0, w, h);
            }
        } else {
            ctx.fillStyle = '#f0f0f0';
            ctx.fillRect(0, 0, w, h);
        }

        // Garment layer: apply the normalized 0..1 Transform (translate, rotate,
        // scale, opacity) exactly as the studio overlay does on screen. The
        // garment keeps its intrinsic aspect ratio: placeGarment contain-fits the
        // loaded image into the canvas (shared geometry), then translates, rotates
        // and scales once. Opacity is clamped and applied here, inside its own
        // save/restore so it cannot leak into later draws. An image that loads
        // with unusable dimensions or cannot be placed is treated like a failed
        // load (body-only) and reports the non-fatal garmentSkipped flag.
        const gUri = resolveGarmentUri(input.garmentSource);
        let garmentSkipped = false;
        if (gUri) {
            try {
                const img = await loadImage(gUri);
                if (img.width <= 0 || img.height <= 0) {
                    garmentSkipped = true;
                    log.warn('export', 'garment image has unusable dimensions, exporting body-only');
                } else {
                    ctx.save();
                    ctx.globalAlpha = Math.max(0, Math.min(1, input.transform.opacity));
                    const placed = placeGarment(
                        ctx,
                        input.transform,
                        { w, h },
                        { w: img.width, h: img.height },
                        (x, y, gw, gh) => ctx.drawImage(img, x, y, gw, gh),
                    );
                    ctx.restore();
                    if (!placed) throw new Error('garment image has unusable dimensions');
                }
            } catch (e) {
              garmentSkipped = true;
              log.warn('export', 'garment image failed to load, exporting body-only', e);
            }
        }

        return {
            kind: 'composite',
            outputPath: canvas.toDataURL('image/jpeg', 0.9),
            ...(garmentSkipped ? { garmentSkipped: true } : {}),
        };
    } catch (e) {
        return { kind: 'composite', outputPath: '', error: String(e) };
    }
}

// Native: degrade to the garment image via the manipulator (single-image only).
// Uses the legacy `manipulateAsync` shape since the new context API needs a
// shared ref we don't have at export time.
async function garmentOnNative(input: ExportInput): Promise<ExportOutput> {
    const gUri = resolveGarmentUri(input.garmentSource);
    if (!gUri) return { kind: 'garment', outputPath: '', error: 'no garment to export' };
    try {
        const out = await manipulateAsync(gUri, [], {
            format: SaveFormat.JPEG,
            compress: 0.9,
            base64: false,
           });
        return { kind: 'garment', outputPath: out.uri };
      } catch (e) {
        return { kind: 'garment', outputPath: '', error: `native export failed: ${String(e)}` };
      }
}

export async function exportTryOn(
    input: ExportInput,
    size: Size = outputSize(),
): Promise<ExportOutput> {
    if (Platform.OS === 'web') return compositeOnWeb(input, size.w, size.h);
    return garmentOnNative(input);
}

// Download a data URI on web (native "Save to Photos" uses the share sheet /
// media library, not a download).
export function downloadDataUri(dataUri: string, filename = 'look.jpg'): void {
    if (Platform.OS !== 'web') return;
    const a = document.createElement('a');
    a.href = dataUri;
    a.download = filename;
    a.click();
}

export { resolveGarmentUri, type ExportInput, type ExportOutput } from './compose';
