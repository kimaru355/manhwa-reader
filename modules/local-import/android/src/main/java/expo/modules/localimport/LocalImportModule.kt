package expo.modules.localimport

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Lets the app read files the user already has: folders of chapters, and PDFs. */
class LocalImportModule : Module() {
  private val context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "App not ready", null)
  private val folders by lazy { FolderFiles(context) }
  private val pdfs by lazy { PdfFiles(context) }

  override fun definition() = ModuleDefinition {
    Name("LocalImport")

    Events("onCopyProgress")

    AsyncFunction("listFolder") { folder: String -> folders.list(folder) }

    // Not on the module's own queue, which runs one call at a time: several files are copied at once, and a chapter can be
    // opened meanwhile.
    AsyncFunction("copyFile") Coroutine { from: String, size: Double, folder: String, name: String ->
      withContext(Dispatchers.IO) {
        var told = System.currentTimeMillis()
        folders.copy(from, size.toLong(), folder, name) { done ->
          val now = System.currentTimeMillis()
          // Only large files take long enough to be worth reporting.
          if (now - told >= 400) {
            told = now
            sendEvent("onCopyProgress", mapOf("from" to from, "done" to done.toDouble()))
          }
        }
      }
    }

    AsyncFunction("deleteFrom") Coroutine { folder: String, files: List<String> -> withContext(Dispatchers.IO) { folders.deleteFrom(folder, files) } }

    AsyncFunction("readText") { uri: String -> folders.text(uri) }

    AsyncFunction("pdfInfo") { uri: String -> pdfs.info(uri) }

    AsyncFunction("pdfText") { uri: String, from: Int, count: Int -> pdfs.texts(uri, from, count) }

    AsyncFunction("pdfPage") { uri: String, page: Int, width: Int, dest: String -> pdfs.draw(uri, page, width, dest) }

    AsyncFunction("pdfClose") { pdfs.close() }

    OnDestroy { pdfs.close() }
  }
}
