# Import a folder or a PDF: design and plan

Approved in conversation on 2026-12-26.

## Why

Read files you already own (novels, manga) in the app, next to your downloads.

## What it does

- **Import** on the Downloads page, also when the page is empty. Two choices: Folder or PDF. Android only.
- Before anything is saved, a sheet shows the title (editable), type, reading mode and chapter list.
- **Folder:** each chapter is a subfolder of images, a PDF, or a text file. Files are copied into the downloads
  location and checked; only then are the originals deleted. Files that aren't chapters are left where they are.
- **PDF:** split by its own chapter list, or every 100 pages without one (20,000 pages = 200 chapters). One copy of
  the PDF is kept and a chapter is a page range of it. The original PDF stays where it is.
- A PDF that is mostly text opens in the novel reader (text size, read aloud); this can be switched to pages before
  importing. Anything else opens in the page reader, drawn a page at a time.
- Afterwards the title is under Downloads, and the reader is offered Favorites, Wishlist or Not now.
- Imported titles never leave the phone: no account sync, comments, recommendations, follows or lookups.

Not included: CBZ/EPUB, password-protected PDFs, scanned-text recognition, picking the split by hand.

## Approaches

| Approach | Trade-off |
|---|---|
| **One PDF, chapters are page ranges (chosen)** | Quick, little extra space. Deleting one chapter frees nothing until the title goes. |
| Save every page as an image | The page reader works unchanged, but 20,000 pages take hours and gigabytes. |
| Cut into one PDF per chapter | Slow, and fonts and images shared between pages are repeated in every file. |

PDF library: `io.legere:pdfiumandroid:1.0.35` (Apache 2.0). Android's own `PdfRenderer` can't list chapters. 1.0.35
is 16 KB aligned on 64-bit phones, needs Android 7 (the app's minimum), and doesn't pull in a newer Kotlin; 2.x is
built with Kotlin 2.3 or later and this project is on 2.2.

## How it fits together

| File | Responsibility |
|---|---|
| `modules/local-import/` | Native: list a folder, copy a file (checked by size), PDF info, text, page to image |
| `src/lib/localImport.ts` | Typed wrapper; null when the module is missing |
| `src/lib/importPlan.ts` | Pure rules: split a PDF, turn a folder listing into chapters, overlap check |
| `src/lib/pdfText.ts` | Pure rules: is a PDF mostly text; page text to paragraphs |
| `src/lib/importer.ts` | Pick, inspect, copy, delete originals |
| `src/lib/downloads.tsx` | `importTitle()`, progress, clean-up after an import that was cut off |
| `src/components/ImportSheet.tsx` | The choice and review sheet |

Data: source id `imported`; the title id starts with `t-` (text) or `p-` (pages), which decides the reader, so it
survives everywhere a title is stored. A PDF chapter has `pdf: { from, count, shared? }`; `shared` means the file is
in the title's folder rather than the chapter's own.

## Rules that are easy to get wrong

- Originals are deleted last, after the list and the title's description are saved.
- A folder inside the downloads location (or containing it) is refused: moving it would delete the downloads.
- Imported chapters keep the order they were imported in ("Prologue" first), not name order.
- Deleting one page-range chapter must not delete the shared PDF.
- An import cut off by the app being closed leaves no half title behind, and the originals are untouched.
- Text files mixed in with image chapters (readme, credits) are skipped, and the sheet says so.

## Tasks

- [x] Pure rules with tests first: `importPlan.ts`, `pdfText.ts`
- [x] Native module and wrapper
- [x] Storage: page-range chapters in `types`, `downloads`, `downloadFolder`, manifest and scan
- [x] Readers, title page, and the online-only features that must skip imported titles
- [x] Import sheet and Downloads page
- [x] Tests, lint, typecheck, Android build, run on an emulator
