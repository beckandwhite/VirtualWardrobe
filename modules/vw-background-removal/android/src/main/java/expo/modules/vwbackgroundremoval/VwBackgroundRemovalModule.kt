package expo.modules.vwbackgroundremoval

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKitException
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * On-device background removal using ML Kit Subject Segmentation
 * (`com.google.android.gms:play-services-mlkit-subject-segmentation`).
 *
 * On success it composites the detected foreground subject(s) into a transparent
 * PNG written to the app cache dir and returns `{ uri, removed: true }`. When no
 * subject is found it returns the original `{ uri, removed: false }` (expected
 * passthrough). Requires Android API 24+ (enforced by the module's minSdk).
 *
 * Unexpected failures — decode, segmentation, the segmentation model not yet
 * downloaded, output write — reject the promise with a stable `ERR_BG_REMOVAL_*`
 * code and a generic message (#238), so the JS wrapper logs them instead of
 * mistaking them for passthrough. Messages never include input URIs, device paths,
 * or underlying error text, and no cause is attached. Never crashes.
 */
class VwBackgroundRemovalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VwBackgroundRemoval")

    AsyncFunction("removeBackground") { uri: String, promise: Promise ->
      // AsyncFunction dispatches off the JS thread; ML Kit work is safe here.
      try {
        val result = removeBackground(uri)
        promise.resolve(result)
      } catch (e: BackgroundRemovalFailure) {
        promise.reject(e.code, e.message, null)
      } catch (e: Throwable) {
        // Anything not classified below: still a failure, never passthrough.
        promise.reject(CODE_SEGMENTATION, MESSAGE_SEGMENTATION, null)
      }
    }
  }

  private fun removeBackground(uri: String): Map<String, Any> {
    val inputFile = resolveFile(uri)
      ?: throw BackgroundRemovalFailure(CODE_DECODE, MESSAGE_DECODE)
    val bitmap = (
      try {
        BitmapFactory.decodeFile(inputFile.absolutePath)
      } catch (e: Throwable) {
        null
      }
    ) ?: throw BackgroundRemovalFailure(CODE_DECODE, MESSAGE_DECODE)

    // Request the foreground confidence mask + a ready-made foreground bitmap.
    val options = SubjectSegmenterOptions.Builder()
      .enableForegroundBitmap()
      .build()

    val segmenter = SubjectSegmentation.getClient(options)

    // Bridge ML Kit's Task API to this synchronous helper. `Tasks.await` throws
    // (wrapping an `MlKitException` with code UNAVAILABLE) while the model still
    // needs downloading: a loggable degradation, distinct from "no subject".
    val image = com.google.mlkit.vision.common.InputImage.fromBitmap(bitmap, 0)
    val segmentationResult = try {
      Tasks.await(segmenter.process(image))
    } catch (e: Throwable) {
      if (isModelUnavailable(e)) {
        throw BackgroundRemovalFailure(CODE_MODEL_UNAVAILABLE, MESSAGE_MODEL_UNAVAILABLE)
      }
      throw BackgroundRemovalFailure(CODE_SEGMENTATION, MESSAGE_SEGMENTATION)
    } finally {
      segmenter.close()
    }

    // `foregroundBitmap` is an ARGB_8888 bitmap with transparent background
    // (union of all detected subjects). Null when no subject was found.
    val foreground = segmentationResult.foregroundBitmap
      ?: return mapOf("uri" to uri, "removed" to false)

    val outputFile = makeOutputFile()
    val written = try {
      FileOutputStream(outputFile).use { out ->
        // PNG preserves the alpha channel; do NOT use JPEG here.
        foreground.compress(Bitmap.CompressFormat.PNG, 100, out)
      }
    } catch (e: Throwable) {
      false
    }
    if (!written) {
      outputFile.delete()
      throw BackgroundRemovalFailure(CODE_WRITE, MESSAGE_WRITE)
    }

    return mapOf("uri" to Uri.fromFile(outputFile).toString(), "removed" to true)
  }

  /** True when the cause chain carries ML Kit's "model not yet available" code. */
  private fun isModelUnavailable(e: Throwable): Boolean {
    var current: Throwable? = e
    while (current != null) {
      if (current is MlKitException && current.errorCode == MlKitException.UNAVAILABLE) {
        return true
      }
      current = if (current.cause === current) null else current.cause
    }
    return false
  }

  /** Accepts `file://` URIs as well as bare filesystem paths. */
  private fun resolveFile(uri: String): File? {
    return try {
      val parsed = Uri.parse(uri)
      val path = if (parsed.scheme == "file") parsed.path else uri
      if (path.isNullOrEmpty()) null else File(path)
    } catch (e: Throwable) {
      null
    }
  }

  private fun makeOutputFile(): File {
    val cacheDir = appContext.reactContext?.cacheDir
      ?: appContext.cacheDirectory
    return File(cacheDir, "vw-bg-removed-${UUID.randomUUID()}.png")
  }

  /** An unexpected failure with a stable code and a log-safe generic message (#238). */
  private class BackgroundRemovalFailure(val code: String, override val message: String) :
    Exception(message)

  private companion object {
    const val CODE_DECODE = "ERR_BG_REMOVAL_DECODE"
    const val CODE_SEGMENTATION = "ERR_BG_REMOVAL_SEGMENTATION"
    const val CODE_MODEL_UNAVAILABLE = "ERR_BG_REMOVAL_MODEL_UNAVAILABLE"
    const val CODE_WRITE = "ERR_BG_REMOVAL_WRITE"

    const val MESSAGE_DECODE = "Background removal failed: input image could not be decoded"
    const val MESSAGE_SEGMENTATION = "Background removal failed: subject segmentation error"
    const val MESSAGE_MODEL_UNAVAILABLE =
      "Background removal unavailable: segmentation model not yet downloaded"
    const val MESSAGE_WRITE = "Background removal failed: cutout could not be written"
  }
}
