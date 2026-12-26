package expo.modules.localimport

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.webkit.MimeTypeMap
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction

/** Lists, copies and deletes files in folders the user picked (and in the app's own storage). */
internal class FolderFiles(private val context: Context) {
  private class Child(val id: String, val name: String, val dir: Boolean, val size: Long)

  private fun rootId(tree: Uri): String =
    if (DocumentsContract.isDocumentUri(context, tree)) DocumentsContract.getDocumentId(tree) else DocumentsContract.getTreeDocumentId(tree)

  private fun children(tree: Uri, id: String): List<Child> {
    val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
    val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE)
    val out = ArrayList<Child>()
    val cursor = context.contentResolver.query(uri, columns, null, null, null) ?: throw IOException("Folder could not be read")
    cursor.use { c ->
      while (c.moveToNext()) {
        val childId = c.getString(0) ?: continue
        out.add(Child(childId, c.getString(1) ?: "", c.getString(2) == Document.MIME_TYPE_DIR, if (c.isNull(3)) -1L else c.getLong(3)))
      }
    }
    return out
  }

  /** Everything in a folder, with subfolders' contents inside them. */
  fun list(folder: String): List<Map<String, Any>> {
    val tree = Uri.parse(folder)
    var count = 0
    fun walk(id: String, depth: Int): List<Map<String, Any>> =
      children(tree, id).map { child ->
        if (++count > MAX_ENTRIES) throw CodedException("ERR_TOO_MANY", "Too many files", null)
        val entry = HashMap<String, Any>()
        entry["uri"] = DocumentsContract.buildDocumentUriUsingTree(tree, child.id).toString()
        entry["name"] = child.name
        entry["dir"] = child.dir
        entry["size"] = child.size.toDouble()
        if (child.dir) entry["children"] = if (depth < MAX_DEPTH) walk(child.id, depth + 1) else emptyList<Map<String, Any>>()
        entry
      }
    return walk(rootId(tree), 1)
  }

  /**
   * Copies a file into a folder and returns its new address. The copy is only kept when it is as long as the
   * original; `size` is the length the original should have, or -1 if not known.
   */
  fun copy(from: String, size: Long, folder: String, name: String, progress: (Long) -> Unit): String {
    val resolver = context.contentResolver
    val source = Uri.parse(from)
    val target = Uri.parse(folder)
    val made: Uri =
      if (target.scheme == "file") {
        val dir = File(target.path!!)
        dir.mkdirs()
        Uri.fromFile(File(dir, name))
      } else {
        // The type has to fit the name's ending, or Android adds another ending to it.
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        DocumentsContract.createDocument(resolver, target, mime ?: "application/octet-stream", name)
          ?: throw IOException("The file could not be created")
      }
    try {
      var copied = 0L
      val input = resolver.openInputStream(source) ?: throw IOException("The file could not be opened")
      input.use { i ->
        val output = resolver.openOutputStream(made, "w") ?: throw IOException("The copy could not be written")
        output.use { o ->
          val buffer = ByteArray(1 shl 17)
          while (true) {
            val n = i.read(buffer)
            if (n < 0) break
            o.write(buffer, 0, n)
            copied += n
            progress(copied)
          }
          o.flush()
        }
      }
      val written = resolver.openFileDescriptor(made, "r")?.use { it.statSize } ?: -1L
      if ((size >= 0 && copied != size) || (written >= 0 && written != copied)) throw IOException("The copy is not complete")
      return made.toString()
    } catch (e: Exception) {
      delete(made)
      if (e.message?.contains("ENOSPC") == true) throw CodedException("ERR_NO_SPACE", "Not enough free space", e)
      throw e
    }
  }

  private fun delete(uri: Uri): Boolean =
    try {
      if (uri.scheme == "file") File(uri.path!!).delete() else DocumentsContract.deleteDocument(context.contentResolver, uri)
    } catch (_: Exception) {
      false
    }

  /**
   * Deletes the given files from a folder, and every folder (that one included) with nothing else left in it.
   * What is in each folder is looked up again first, so a file that wasn't named is never deleted.
   * Returns how many of them could not be deleted.
   */
  fun deleteFrom(folder: String, imported: List<String>): Int {
    val tree = Uri.parse(folder)
    val gone = imported.mapTo(HashSet()) { DocumentsContract.getDocumentId(Uri.parse(it)) }
    var failed = 0

    /** `whole`: nothing but imported files is left in here. `named`: how many of those there are. */
    class Node(val id: String, val plain: List<Child>, val dirs: List<Node>) {
      val whole: Boolean = plain.all { it.id in gone || it.name.lowercase() in LEFTOVERS } && dirs.all { it.whole }
      val named: Int = plain.count { it.id in gone } + dirs.sumOf { it.named }
    }
    fun read(id: String, depth: Int): Node {
      val (dirs, plain) = children(tree, id).partition { it.dir }
      // Deeper than what is listed when importing: counted as something else, so it stays.
      if (depth > MAX_DEPTH && dirs.isNotEmpty()) return Node(id, dirs + plain, emptyList())
      return Node(id, plain, dirs.map { read(it.id, depth + 1) })
    }
    fun clear(node: Node) {
      // Nothing imported in here: not ours to touch, even if it is empty.
      if (node.named == 0) return
      if (node.whole && delete(DocumentsContract.buildDocumentUriUsingTree(tree, node.id))) return
      for (f in node.plain) if (f.id in gone && !delete(DocumentsContract.buildDocumentUriUsingTree(tree, f.id))) failed++
      node.dirs.forEach(::clear)
    }
    clear(read(rootId(tree), 1))
    return failed
  }

  /**
   * A text file's contents. Text files don't say how they are encoded, so: the mark some start with, then UTF-8, then
   * the usual Chinese encoding if that gives mostly Chinese text, then the usual Western one.
   */
  fun text(uri: String): String {
    val bytes = context.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() } ?: throw IOException("The file could not be opened")
    fun starts(vararg mark: Int) = bytes.size >= mark.size && mark.indices.all { bytes[it] == mark[it].toByte() }
    if (starts(0xFF, 0xFE)) return String(bytes, Charsets.UTF_16LE)
    if (starts(0xFE, 0xFF)) return String(bytes, Charsets.UTF_16BE)
    strict(bytes, Charsets.UTF_8)?.let { return it }
    if (Charset.isSupported("GB18030")) {
      strict(bytes, Charset.forName("GB18030"))?.let { s ->
        val other = s.count { it.code > 0x7F }
        val chinese = s.count { it.code in 0x3000..0x9FFF || it.code in 0xFF00..0xFFEF }
        if (chinese > other * 0.9 && chinese > s.length * 0.2) return s
      }
    }
    return String(bytes, Charset.forName("windows-1252"))
  }

  /** The text, or null if the bytes aren't valid in this encoding. */
  private fun strict(bytes: ByteArray, charset: Charset): String? =
    try {
      charset.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
        .decode(ByteBuffer.wrap(bytes)).toString()
    } catch (_: CharacterCodingException) {
      null
    }

  private companion object {
    const val MAX_DEPTH = 6
    const val MAX_ENTRIES = 200_000

    /** Files a phone or computer adds by itself; a folder with only these counts as empty. */
    val LEFTOVERS = setOf(".nomedia", "thumbs.db", "desktop.ini", ".ds_store")
  }
}
