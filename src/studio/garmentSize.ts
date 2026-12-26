import { Image, type ImageSourcePropType, type ImageURISource } from 'react-native';
import { Asset } from 'expo-asset';
import { isUsableSize, type Size } from '@/composer/geometry';

// Resolve a garment image source to its intrinsic pixel size, or null when it is
// not (yet) knowable. Handles the three shapes the studio produces: a bundled
// asset (number — the sample garment), an `{ uri }` source (wardrobe / catalog /
// picked files), and a pre-sized static source. Always settles — failures
// resolve to null so the studio simply keeps saving disabled.
//
// Kept out of the hook so the platform image APIs sit behind one seam the studio
// tests can replace.

function fromUri(uri: string): Promise<Size | null> {
    return new Promise((resolve) => {
        Image.getSize(
            uri,
            (w, h) => resolve(isUsableSize({ w, h }) ? { w, h } : null),
            () => resolve(null),
        );
    });
}

export async function resolveGarmentSize(source: ImageSourcePropType): Promise<Size | null> {
    try {
        if (typeof source === 'number') {
            const asset = Asset.fromModule(source);
            const size = { w: asset.width ?? 0, h: asset.height ?? 0 };
            if (isUsableSize(size)) return size;
            return asset.uri ? await fromUri(asset.uri) : null;
        }
        const first: ImageURISource | undefined = Array.isArray(source)
            ? (source as readonly ImageURISource[])[0]
            : (source as ImageURISource | undefined);
        if (first && typeof first === 'object') {
            const sized = { w: Number(first.width ?? 0), h: Number(first.height ?? 0) };
            if (isUsableSize(sized)) return sized;
            return first.uri ? await fromUri(first.uri) : null;
        }
    } catch {
        // fall through: an unreadable source is "size unknown", not a crash
    }
    return null;
}
