/**
 * useCapture hook tests (#224).
 *
 * `tests/screens/capture.test.tsx` mocks the whole `@/capture` module, so the
 * hook's own permission / cancel / persist logic was never exercised. This suite
 * renders the real hook via RNTL's `renderHook` (jest-expo screens project) and
 * mocks only its platform seams: `expo-image-picker`, `expo-file-system`
 * (`Paths`, `File`), the library picker, and `Platform.OS`.
 */
import { renderHook, act } from "@testing-library/react-native";
import { Platform } from "react-native";

// ── module-level mocks ────────────────────────────────────────────────────────

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));

jest.mock("expo-file-system", () => {
  const createDirectory = jest.fn();
  const copy = jest.fn();
  // `new File(dir, name)` joins into a docs-dir URI; `new File(uri)` wraps a source.
  const File = jest.fn().mockImplementation((...parts: unknown[]) => {
    const uri =
      parts.length === 1
        ? String(parts[0])
        : `${(parts[0] as { uri: string }).uri}/${String(parts[1])}`;
    return { uri, copy };
  });
  return {
    Paths: { document: { uri: "file:///docs", createDirectory } },
    File,
    __copy: copy,
  };
});

jest.mock("@/capture/pickImage", () => ({
  pickImageFromLibrary: jest.fn(),
}));

jest.mock("@/log", () => ({
  log: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

// ── imports after mocks ───────────────────────────────────────────────────────
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import { pickImageFromLibrary } from "@/capture/pickImage";
import { log } from "@/log";
import { useCapture } from "@/capture/useCapture";

const mockPicker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const mockPickLibrary = pickImageFromLibrary as jest.MockedFunction<
  typeof pickImageFromLibrary
>;
const mockFs = FileSystem as unknown as {
  Paths: { document: { uri: string; createDirectory: jest.Mock } };
  File: jest.Mock;
  __copy: jest.Mock;
};

const originalOS = Platform.OS;

function setOS(os: typeof Platform.OS) {
  Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });
}

function grantCamera(granted: boolean) {
  mockPicker.requestCameraPermissionsAsync.mockResolvedValue({
    granted,
  } as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>);
}

function cameraReturns(result: unknown) {
  mockPicker.launchCameraAsync.mockResolvedValue(
    result as Awaited<ReturnType<typeof ImagePicker.launchCameraAsync>>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  setOS("ios");
  jest.spyOn(Date, "now").mockReturnValue(1700000000000);
});

afterEach(() => {
  jest.restoreAllMocks();
  setOS(originalOS);
});

// ── native ────────────────────────────────────────────────────────────────────

describe("useCapture (native)", () => {
  it("reports the camera as available before any permission prompt", async () => {
    const { result } = await renderHook(() => useCapture());
    expect(result.current.cameraAvailable).toBe(true);
  });

  it("camera capture copies the asset into the captures docs dir and returns the stable path", async () => {
    grantCamera(true);
    cameraReturns({
      canceled: false,
      assets: [{ uri: "file:///tmp/cam.jpg" }],
    });
    const { result } = await renderHook(() => useCapture());

    let out: Awaited<ReturnType<typeof result.current.takePhoto>> = null;
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(mockPicker.launchCameraAsync).toHaveBeenCalledWith({
      mediaTypes: "images",
      quality: 0.7,
    });
    expect(mockFs.Paths.document.createDirectory).toHaveBeenCalledWith(
      "captures",
    );
    expect(mockFs.File).toHaveBeenCalledWith(
      mockFs.Paths.document,
      "captures/1700000000000.jpg",
    );
    expect(mockFs.File).toHaveBeenCalledWith("file:///tmp/cam.jpg");
    expect(mockFs.__copy).toHaveBeenCalledWith(
      expect.objectContaining({
        uri: "file:///docs/captures/1700000000000.jpg",
      }),
      { overwrite: true },
    );
    expect(out).toEqual({
      uri: "file:///docs/captures/1700000000000.jpg",
      source: "camera",
    });
    expect(result.current.cameraAvailable).toBe(true);
  });

  it("library capture persists the picked image and returns the stable path", async () => {
    mockPickLibrary.mockResolvedValue({ uri: "file:///tmp/lib.jpg" } as Awaited<
      ReturnType<typeof pickImageFromLibrary>
    >);
    const { result } = await renderHook(() => useCapture());

    let out: Awaited<ReturnType<typeof result.current.takePhoto>> = null;
    await act(async () => {
      out = await result.current.takePhoto("library");
    });

    expect(mockPicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(mockFs.File).toHaveBeenCalledWith("file:///tmp/lib.jpg");
    expect(out).toEqual({
      uri: "file:///docs/captures/1700000000000.jpg",
      source: "library",
    });
  });

  it("library cancel resolves null without persisting", async () => {
    mockPickLibrary.mockResolvedValue(null);
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("library");
    });

    expect(out).toBeNull();
    expect(mockFs.__copy).not.toHaveBeenCalled();
  });

  it("camera permission denial resolves null and flips cameraAvailable to false", async () => {
    grantCamera(false);
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(out).toBeNull();
    expect(mockPicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(result.current.cameraAvailable).toBe(false);
  });

  it("camera cancel resolves null without persisting", async () => {
    grantCamera(true);
    cameraReturns({ canceled: true, assets: null });
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(out).toBeNull();
    expect(mockFs.__copy).not.toHaveBeenCalled();
    expect(result.current.cameraAvailable).toBe(true);
  });

  it("camera result with no assets resolves null", async () => {
    grantCamera(true);
    cameraReturns({ canceled: false, assets: [] });
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(out).toBeNull();
  });

  it("a persist failure is logged and resolves null instead of throwing", async () => {
    grantCamera(true);
    cameraReturns({
      canceled: false,
      assets: [{ uri: "file:///tmp/cam.jpg" }],
    });
    const boom = new Error("disk full");
    mockFs.__copy.mockImplementationOnce(() => {
      throw boom;
    });
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(out).toBeNull();
    expect(log.error).toHaveBeenCalledWith("useCapture", "failed", boom);
  });
});

// ── web ───────────────────────────────────────────────────────────────────────

describe("useCapture (web)", () => {
  beforeEach(() => setOS("web"));

  it("reports the camera as unavailable on web initially", async () => {
    const { result } = await renderHook(() => useCapture());
    expect(result.current.cameraAvailable).toBe(false);
  });

  it("library capture returns the object URL untouched (no docs-dir copy)", async () => {
    mockPickLibrary.mockResolvedValue({
      uri: "blob:http://localhost/abc",
    } as Awaited<ReturnType<typeof pickImageFromLibrary>>);
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("library");
    });

    expect(out).toEqual({
      uri: "blob:http://localhost/abc",
      source: "library",
    });
    expect(mockFs.Paths.document.createDirectory).not.toHaveBeenCalled();
    expect(mockFs.File).not.toHaveBeenCalled();
  });

  it("camera capture returns the captured URI untouched", async () => {
    grantCamera(true);
    cameraReturns({
      canceled: false,
      assets: [{ uri: "blob:http://localhost/cam" }],
    });
    const { result } = await renderHook(() => useCapture());

    let out: unknown = "unset";
    await act(async () => {
      out = await result.current.takePhoto("camera");
    });

    expect(out).toEqual({ uri: "blob:http://localhost/cam", source: "camera" });
    expect(mockFs.__copy).not.toHaveBeenCalled();
  });
});
