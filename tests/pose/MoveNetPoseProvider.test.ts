import { MoveNetPoseProvider } from '../../src/pose/MoveNetPoseProvider';
import { loadPoseDetector, PoseUnavailable, type PoseDetectorLike } from '../../src/pose/poseLoader';
import { COCO_KEYPOINT_NAMES, type RawKeypoint } from '../../src/pose/keypoints';
import { safeEstimate } from '../../src/pose/PoseProvider';

jest.mock('../../src/pose/poseLoader', () => {
    const actual = jest.requireActual('../../src/pose/poseLoader');
    return {
        ...actual,
        loadPoseDetector: jest.fn(),
    };
});

// The 17 COCO points the composer consumes, in normalized 0..1 image space.
function normalizedPose(): RawKeypoint[] {
    return COCO_KEYPOINT_NAMES.map((_, i) => ({
        x: 0.5,
        y: i * (1 / COCO_KEYPOINT_NAMES.length),
        score: 0.9,
    }));
}

// What @tensorflow-models/pose-detection actually emits: the same points
// multiplied into the image's pixel space (x *= width, y *= height) before
// being returned. The provider must normalize them back exactly once, against
// the decoded image's intrinsic dimensions.
function pixelPose(width: number, height: number): RawKeypoint[] {
    return normalizedPose().map((kp) => ({
        ...kp,
        x: kp.x * width,
        y: kp.y * height,
    }));
}

function fakeDetector(poses: { keypoints: RawKeypoint[] }[]): PoseDetectorLike {
    return {
        async estimatePoses() {
            return poses;
        },
    };
}

// Install a decoded-image fake on globalThis.Image. The provider decodes the
// body URI through `Image`, then reads naturalWidth / naturalHeight off the
// decoded element — the intrinsic pixel dimensions the detector's coordinates
// are relative to (never the rendered CSS size).
function installFakeImage(width: number, height: number): void {
    globalThis.Image = class {
        crossOrigin = '';
        onload: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        naturalWidth = width;
        naturalHeight = height;
        private _src = '';
        set src(val: string) {
            this._src = val;
            setTimeout(() => this.onload?.(), 0);
        }
        get src() {
            return this._src;
        }
    } as any;
}

describe('MoveNetPoseProvider', () => {
    let originalImage: any;

    beforeAll(() => {
        originalImage = globalThis.Image;
    })

    afterEach(() => {
        jest.clearAllMocks();
        globalThis.Image = originalImage;
    })

    describe('estimate — pixel → normalized boundary', () => {
        it('normalizes a 640×960 detector point (320,480) to (0.5,0.5)', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([
                {
                    keypoints: [
                        { x: 320, y: 480, score: 1 }, // image centre, in pixels
                    ],
                },
            ]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://photo');
            expect(kps).toHaveLength(1);
            expect(kps[0].x).toBe(0.5);
            expect(kps[0].y).toBe(0.5);
            expect(kps[0].name).toBe('nose'); // first COCO point
        });

        it('normalizes a differently sized image at the same relative position identically', async () => {
            // Landscape 960×640: (480,320) is the same relative position as
            // (320,480) on 640×960 — both must normalize to (0.5,0.5).
            installFakeImage(960, 640);
            const detector = fakeDetector([
                { keypoints: [{ x: 480, y: 320, score: 1 }] },
            ]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://photo');
            expect(kps[0].x).toBe(0.5);
            expect(kps[0].y).toBe(0.5);
        });

        it('returns mapped keypoints on successful inference', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://photo');
            expect(kps).toHaveLength(17);
            expect(kps[0].name).toBe('nose');
            expect(kps[16].name).toBe('right_ankle');
            // Every retained point is normalized back into 0..1.
            expect(kps.every((k) => k.x >= 0 && k.x <= 1 && k.y >= 0 && k.y <= 1)).toBe(true);
        });

        it('returns empty array when no poses are detected', async () => {
            const detector = fakeDetector([]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://blank');
            expect(kps).toEqual([]);
        });

        it('propagates inference rejection', async () => {
            const detector = {
                async estimatePoses() {
                    throw new Error('inference failed');
                },
            };
            const provider = new MoveNetPoseProvider(detector);
            await expect(provider.estimate('body://fail')).rejects.toThrow('inference failed');
        });

        it('clamps out-of-range detector coordinates into 0..1', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([
                {
                    keypoints: [
                        { x: -100, y: 2000, score: 1 }, // outside the image
                        { x: 320, y: 480, score: 1 },
                    ],
                },
            ]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://photo');
            expect(kps[0].x).toBe(0);
            expect(kps[0].y).toBe(1);
            expect(kps[1].x).toBe(0.5);
            expect(kps[1].y).toBe(0.5);
        });

        it('drops keypoints with non-finite coordinates', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([
                {
                    keypoints: [
                        { x: Number.NaN, y: 480, score: 1 },
                        { x: 320, y: Number.POSITIVE_INFINITY, score: 1 },
                        { x: 320, y: 480, score: 1 },
                    ],
                },
            ]);
            const provider = new MoveNetPoseProvider(detector);
            const kps = await provider.estimate('body://photo');
            expect(kps).toHaveLength(1);
            expect(kps[0].x).toBe(0.5);
            expect(kps[0].y).toBe(0.5);
        });

        it('still filters keypoints below the confidence floor', async () => {
            installFakeImage(640, 960);
            const raw = pixelPose(640, 960);
            raw[3] = { ...raw[3], score: 0.1 }; // below the 0.3 floor
            const provider = new MoveNetPoseProvider(fakeDetector([{ keypoints: raw }]));
            const kps = await provider.estimate('body://photo');
            expect(kps).toHaveLength(16);
            expect(kps.find((k) => k.name === 'left_ear')).toBeUndefined();
        });

        it('lazily loads detector if none provided in constructor', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            (loadPoseDetector as jest.Mock).mockResolvedValue(detector);

            const provider = new MoveNetPoseProvider();
            const kps = await provider.estimate('body://photo');

            expect(loadPoseDetector).toHaveBeenCalledTimes(1);
            expect(kps).toHaveLength(17);
        });
    });

    describe('invalid intrinsic dimensions', () => {
        const invalidDimensions: [string, number, number][] = [
            ['zero width', 0, 960],
            ['zero height', 640, 0],
            ['negative width', -640, 960],
            ['NaN width', Number.NaN, 960],
            ['infinite height', 640, Number.POSITIVE_INFINITY],
        ];
        for(const [label, width, height] of invalidDimensions) {
            it(`rejects estimation with ${label}`, async () => {
                installFakeImage(width, height);
                const provider = new MoveNetPoseProvider(
                    fakeDetector([{ keypoints: pixelPose(640, 960) }]),
                );
                await expect(provider.estimate('body://photo')).rejects.toThrow(PoseUnavailable);
            });
        }

        it('rejects estimation when intrinsic dimensions are missing', async () => {
            // A decoded-image fake without naturalWidth / naturalHeight: the
            // provider must reject rather than invent dimensions.
            globalThis.Image = class {
                crossOrigin = '';
                onload: (() => void) | null = null;
                onerror: ((e: unknown) => void) | null = null;
                private _src = '';
                set src(val: string) {
                    this._src = val;
                    setTimeout(() => this.onload?.(), 0);
                }
                get src() {
                    return this._src;
                }
            } as any;
            const provider = new MoveNetPoseProvider(
                fakeDetector([{ keypoints: pixelPose(640, 960) }]),
            );
            await expect(provider.estimate('body://photo')).rejects.toThrow(PoseUnavailable);
        });

        it('degrades invalid dimensions to [] through safeEstimate (manual fallback)', async () => {
            installFakeImage(0, 960);
            const provider = new MoveNetPoseProvider(
                fakeDetector([{ keypoints: pixelPose(640, 960) }]),
            );
            const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
            expect(await safeEstimate(provider, 'body://photo')).toEqual([]);
            warn.mockRestore();
        });
    });

    describe('toDecodableSource (via estimate)', () => {
        it('handles image load success in browser environment', async () => {
            installFakeImage(640, 960);
            const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            const provider = new MoveNetPoseProvider(detector);
            const spySource = jest.spyOn(detector, 'estimatePoses');

            await provider.estimate('body://photo');
            expect(spySource).toHaveBeenCalledWith(expect.any(Object));
        });

        it('handles image load failure in browser environment', async () => {
            const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            const provider = new MoveNetPoseProvider(detector);

            globalThis.Image = class {
                crossOrigin = '';
                onload: (() => void) | null = null;
                onerror: ((e: unknown) => void) | null = null;
                private _src = '';
                set src(val: string) {
                    this._src = val;
                    setTimeout(() => this.onerror?.(new Error('load failed')), 0);
                }
                get src() {
                    return this._src;
                }
            } as any;

            await expect(provider.estimate('body://fail')).rejects.toThrow('load failed');
        });

        it('rejects a non-DOM string source instead of inventing dimensions', async () => {
            // `Image` is undefined (non-DOM): the source stays a raw string, so
            // there are no intrinsic dimensions to normalize against. The
            // detector still receives the string (the load path stays
            // exercisable), but estimation must reject rather than emit
            // geometry normalized against invented dimensions.
            const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            const provider = new MoveNetPoseProvider(detector);
            const spySource = jest.spyOn(detector, 'estimatePoses');

            (globalThis as any).Image = undefined;

            await expect(provider.estimate('body://photo')).rejects.toThrow(PoseUnavailable);
            expect(spySource).toHaveBeenCalledWith('body://photo');
        });
    });

    describe('reset', () => {
        it('drops the detector and reloads it on next estimate', async () => {
            installFakeImage(640, 960);
            const detector1 = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            const detector2 = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
            (loadPoseDetector as jest.Mock)
                .mockResolvedValueOnce(detector1)
                .mockResolvedValueOnce(detector2);

            const provider = new MoveNetPoseProvider();
            await provider.estimate('body://1');
            expect(loadPoseDetector).toHaveBeenCalledTimes(1);

            provider.reset();
            await provider.estimate('body://2');
            expect(loadPoseDetector).toHaveBeenCalledTimes(2);
        });
    });
});