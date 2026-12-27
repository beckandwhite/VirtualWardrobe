import ExpoModulesCore
import Vision
import CoreImage
import UIKit

/// On-device background removal.
///
/// iOS 17+ uses Vision's `VNGenerateForegroundInstanceMaskRequest` to detect the
/// foreground subject(s), composites them against transparency, and writes a
/// transparent PNG to the caches directory. On iOS < 17, or when no subject is
/// found, the original URI is resolved with `removed: false` (expected passthrough).
///
/// Unexpected failures (decode, segmentation, rendering, output write) reject the
/// promise with a stable `ERR_BG_REMOVAL_*` code and a generic message (#238), so the
/// JS wrapper can log them instead of mistaking them for passthrough. Messages never
/// include input URIs, device paths, or underlying error text. The module never crashes.
public final class VwBackgroundRemovalModule: Module {
  private let ciContext = CIContext()

  public func definition() -> ModuleDefinition {
    Name("VwBackgroundRemoval")

    AsyncFunction("removeBackground") { (uri: String, promise: Promise) in
      // Run off the main thread; Vision work is CPU/GPU heavy.
      DispatchQueue.global(qos: .userInitiated).async {
        let fallback: [String: Any] = ["uri": uri, "removed": false]

        guard #available(iOS 17.0, *) else {
          promise.resolve(fallback)
          return
        }

        do {
          let result = try self.removeBackground(uri: uri)
          promise.resolve(result)
        } catch let failure as BackgroundRemovalFailure {
          promise.reject(failure.code, failure.message)
        } catch {
          // Anything not classified below: still a failure, never passthrough.
          promise.reject(
            BackgroundRemovalFailure.segmentation.code,
            BackgroundRemovalFailure.segmentation.message
          )
        }
      }
    }
  }

  @available(iOS 17.0, *)
  private func removeBackground(uri: String) throws -> [String: Any] {
    let fallback: [String: Any] = ["uri": uri, "removed": false]

    // Resolve the input file:// (or plain path) URI to a CIImage.
    guard let inputURL = Self.resolveURL(from: uri),
          let inputImage = CIImage(contentsOf: inputURL) else {
      throw BackgroundRemovalFailure.decode
    }

    // Vision expects a CGImage / pixel handler input.
    guard let cgImage = ciContext.createCGImage(inputImage, from: inputImage.extent) else {
      throw BackgroundRemovalFailure.decode
    }

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])

    do {
      try handler.perform([request])
    } catch {
      throw BackgroundRemovalFailure.segmentation
    }

    guard let observation = request.results?.first,
          !observation.allInstances.isEmpty else {
      // No subject detected.
      return fallback
    }

    // Union of all detected instances -> a single masked image with alpha.
    let maskedPixelBuffer: CVPixelBuffer
    do {
      maskedPixelBuffer = try observation.generateMaskedImage(
        ofInstances: observation.allInstances,
        from: handler,
        croppedToInstancesExtent: false
      )
    } catch {
      throw BackgroundRemovalFailure.render
    }

    let maskedImage = CIImage(cvPixelBuffer: maskedPixelBuffer)

    // Write a transparent PNG (alpha preserved). Use a premultiplied RGBA
    // color space + format so the alpha channel survives.
    guard let outputCGImage = ciContext.createCGImage(
      maskedImage,
      from: maskedImage.extent,
      format: .RGBA8,
      colorSpace: CGColorSpaceCreateDeviceRGB()
    ) else {
      throw BackgroundRemovalFailure.render
    }

    let outputImage = UIImage(cgImage: outputCGImage)
    guard let pngData = outputImage.pngData() else {
      throw BackgroundRemovalFailure.render
    }

    let outputURL = Self.makeOutputURL()
    do {
      try pngData.write(to: outputURL, options: .atomic)
    } catch {
      throw BackgroundRemovalFailure.write
    }

    return ["uri": outputURL.absoluteString, "removed": true]
  }

  /// Accepts `file://` URIs as well as bare filesystem paths.
  private static func resolveURL(from uri: String) -> URL? {
    if let url = URL(string: uri), url.scheme != nil {
      return url
    }
    return URL(fileURLWithPath: uri)
  }

  private static func makeOutputURL() -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let filename = "vw-bg-removed-\(UUID().uuidString).png"
    return caches.appendingPathComponent(filename)
  }
}

/// Unexpected background-removal failures (#238). Each maps to a stable code and a
/// generic message that is safe to log: no URIs, paths, or underlying error text.
private enum BackgroundRemovalFailure: Error {
  case decode
  case segmentation
  case render
  case write

  var code: String {
    switch self {
    case .decode: return "ERR_BG_REMOVAL_DECODE"
    case .segmentation: return "ERR_BG_REMOVAL_SEGMENTATION"
    case .render: return "ERR_BG_REMOVAL_RENDER"
    case .write: return "ERR_BG_REMOVAL_WRITE"
    }
  }

  var message: String {
    switch self {
    case .decode: return "Background removal failed: input image could not be decoded"
    case .segmentation: return "Background removal failed: subject segmentation error"
    case .render: return "Background removal failed: cutout could not be rendered"
    case .write: return "Background removal failed: cutout could not be written"
    }
  }
}
