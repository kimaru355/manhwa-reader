package expo.modules.localimport

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import io.legere.pdfiumandroid.PdfDocument
import io.legere.pdfiumandroid.PdfPasswordException
import io.legere.pdfiumandroid.PdfiumCore
import java.io.File
import java.io.IOException
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Reads PDFs: their chapter list, their text, and their pages as images. */
internal class PdfFiles(private val context: Context) {
  private val core by lazy { PdfiumCore(context) }

  /** The PDF being read stays open, so each page doesn't have to open a large file again. */
  private var openUri: String? = null
  private var openDoc: PdfDocument? = null
  private var uses = 0

  @Synchronized
  fun close() {
    try {
      openDoc?.close()
    } catch (_: Exception) {
    }
    openDoc = null
    openUri = null
    uses = 0
  }

  private fun document(uri: String): PdfDocument {
    // Opened afresh now and then, so what the library keeps of past pages can't grow without end.
    if (openUri != uri || ++uses > REOPEN_AFTER) close()
    openDoc?.let { return it }
    val parsed = Uri.parse(uri)
    val fd =
      if (parsed.scheme == "file") {
        ParcelFileDescriptor.open(File(parsed.path!!), ParcelFileDescriptor.MODE_READ_ONLY)
      } else {
        context.contentResolver.openFileDescriptor(parsed, "r") ?: throw IOException("The PDF could not be opened")
      }
    if (fd.statSize < 0) {
      fd.close()
      // Some cloud drives only stream a file from start to end; a PDF needs to be read from anywhere.
      throw CodedException("ERR_NOT_SEEKABLE", "The PDF has to be copied first", null)
    }
    val doc =
      try {
        core.newDocument(fd)
      } catch (e: PdfPasswordException) {
        fd.close()
        throw CodedException("ERR_PDF_PASSWORD", "The PDF is protected by a password", e)
      } catch (e: Exception) {
        fd.close()
        throw CodedException("ERR_PDF_UNREADABLE", "The PDF could not be read", e)
      }
    openDoc = doc
    openUri = uri
    return doc
  }

  /** Number of pages, the chapter list (outermost first, in order), and how much text a sample of pages has. */
  @Synchronized
  fun info(uri: String): Map<String, Any> {
    val doc = document(uri)
    val pages = doc.getPageCount()
    val outline = ArrayList<Map<String, Any>>()
    fun walk(items: List<PdfDocument.Bookmark>, level: Int) {
      for (b in items) {
        outline.add(mapOf("title" to (b.title ?: "").replace("\u0000", ""), "page" to b.pageIdx.toInt(), "level" to level))
        walk(b.children, level + 1)
      }
    }
    walk(doc.getTableOfContents(), 0)
    val n = minOf(SAMPLE, pages)
    val chars = (0 until n).map { i -> text(doc, ((i + 0.5) * pages / n).toInt()).count { !it.isWhitespace() } }
    return mapOf("pages" to pages, "outline" to outline, "chars" to chars)
  }

  private fun text(doc: PdfDocument, page: Int): String =
    try {
      doc.openPage(page).use { p ->
        p.openTextPage().use { t ->
          val n = t.textPageCountChars()
          if (n > 0) (t.textPageGetText(0, n) ?: "").replace("\u0000", "") else ""
        }
      }
    } catch (_: Exception) {
      // One damaged page doesn't hide the rest.
      ""
    }

  @Synchronized
  fun texts(uri: String, from: Int, count: Int): List<String> {
    val doc = document(uri)
    val end = minOf(from + count, doc.getPageCount())
    return (from until end).map { text(doc, it) }
  }

  /** Draws a page `width` pixels wide into the file `dest`. The file is only there once it is complete. */
  fun draw(uri: String, page: Int, width: Int, dest: String) {
    val bitmap = render(uri, page, width)
    val file = File(Uri.parse(dest).path!!)
    val part = File("${file.path}.part")
    try {
      file.parentFile?.mkdirs()
      part.outputStream().use { if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it)) throw IOException("The page could not be saved") }
      if (!part.renameTo(file)) throw IOException("The page could not be saved")
    } finally {
      bitmap.recycle()
      part.delete()
    }
  }

  @Synchronized
  private fun render(uri: String, page: Int, width: Int): Bitmap =
    document(uri).openPage(page).use { p ->
      val ratio = p.getPageHeightPoint().toDouble() / p.getPageWidthPoint().coerceAtLeast(1)
      // Very tall pages (webtoon strips) are drawn a little smaller, to fit in memory.
      val scale = minOf(1.0, sqrt(MAX_PIXELS / (width.toDouble() * width * ratio.coerceAtLeast(0.01))))
      val w = (width * scale).roundToInt().coerceAtLeast(1)
      val h = (w * ratio).roundToInt().coerceAtLeast(1)
      val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
      bitmap.eraseColor(Color.WHITE)
      p.renderPageBitmap(bitmap, 0, 0, w, h, renderAnnot = true)
      bitmap
    }

  private companion object {
    const val SAMPLE = 12
    const val REOPEN_AFTER = 300
    const val MAX_PIXELS = 16_000_000.0
  }
}
