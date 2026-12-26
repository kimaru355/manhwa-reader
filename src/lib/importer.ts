import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';

import { newChapterFolder, saveCoverToFolder, seriesFolder } from './downloadFolder';
import { friendly, FriendlyError } from './errors';
import { chapterDir, extOf, removeDir, seriesDir } from './files';
import { importedSeries } from './imported';
import {
  canRead,
  chaptersFor,
  foldersOverlap,
  planFolder,
  splitPdf,
  titleFromName,
  type Entry,
  type FolderChapter,
  type PdfPart,
  type ReadAs,
} from './importPlan';
import { localImport } from './localImport';
import { looksLikeText } from './pdfText';
import type { Category, Chapter, DownloadedChapter, DownloadedSeries, Folder } from './types';
import { mapLimit, nameFromUri } from './util';

/** Files made while importing: a PDF that had to be copied before it could be read, and covers. */
const WORK = `${FS.cacheDirectory}import/`;
const COVER_WIDTH = 600;
/** Chapters, and files of each, copied at the same time. */
const CHAPTERS_AT_ONCE = 3;
const FILES_AT_ONCE = 3;

/** What was picked, looked through but not saved yet. */
export type ImportDraft = {
  title: string;
  /** How it is read unless the reader changes it. */
  as: ReadAs;
  /** Both ways are possible, so the reader can choose. */
  canSwitch: boolean;
  /** Files that aren't chapters. */
  skipped: string[];
  /** The picked folder, whose imported files are deleted at the end. A picked PDF stays where it is. */
  originals?: string;
} & (
  | { from: 'pdf'; pdf: { uri: string; size: number; original: string }; parts: PdfPart[]; listed: boolean }
  | { from: 'folder'; chapters: FolderChapter[]; cover?: Entry; pdfPages: Record<string, number> }
);

export type ImportChoice = { title: string; category: Category; as: ReadAs };

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

/** Says what went wrong with an import in plain words. */
export function importError(e: unknown): string {
  switch (codeOf(e)) {
    case 'ERR_PDF_PASSWORD':
      return 'This PDF is protected by a password, so it can’t be imported.';
    case 'ERR_PDF_UNREADABLE':
      return 'This file couldn’t be read as a PDF. It may be damaged.';
    case 'ERR_NO_SPACE':
      return 'There isn’t enough free space on this phone.';
    case 'ERR_TOO_MANY':
      return 'This folder has too many files. Choose the folder of one title.';
  }
  // Nothing here uses the internet, so an error is never about the connection.
  return e instanceof FriendlyError ? friendly(e) : 'Something went wrong while reading or copying the files. Please try again.';
}

const native = () => {
  if (!localImport) throw new FriendlyError('Update the app to import files.');
  return localImport;
};

async function pdfDraft(original: string, name: string, size: number, originals?: string): Promise<ImportDraft> {
  let uri = original;
  let info;
  try {
    info = await native().pdfInfo(uri);
  } catch (e) {
    // A cloud drive can only hand the file over from start to end: copy it first, then read the copy.
    if (codeOf(e) !== 'ERR_NOT_SEEKABLE') throw e;
    await clearWork();
    uri = await native().copyFile(uri, size, WORK, 'picked.pdf');
    info = await native().pdfInfo(uri);
  }
  const { parts, listed } = splitPdf(info.pages, info.outline);
  if (!parts.length) throw new FriendlyError('This PDF has no pages.');
  return {
    from: 'pdf',
    title: titleFromName(name),
    as: looksLikeText(info.chars) ? 'text' : 'pages',
    // Without any text at all there is nothing for the novel reader to show.
    canSwitch: info.chars.some((n) => n > 0),
    skipped: [],
    ...(originals ? { originals } : {}),
    pdf: { uri, size, original },
    parts,
    listed,
  };
}

/** Lets the reader pick a PDF and looks through it. Null if they cancelled. */
export async function pickPdf(onReading: () => void): Promise<ImportDraft | null> {
  // Copying to the cache first would hold up the picker for a large file, and need its space twice.
  const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: false });
  if (res.canceled) return null;
  onReading();
  const [file] = res.assets;
  return pdfDraft(file.uri, file.name, file.size ?? -1);
}

/**
 * Lets the reader pick a folder and finds the chapters in it. `taken` are the folders downloads are kept in.
 * Null if they cancelled.
 */
export async function pickFolder(taken: string[], onReading: (done?: number, total?: number) => void): Promise<ImportDraft | null> {
  const res = await FS.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!res.granted) return null;
  const root = res.directoryUri;
  if (taken.some((t) => foldersOverlap(root, t))) {
    throw new FriendlyError('Your downloads are kept in this folder. Choose the folder of the title you want to import.');
  }
  onReading();
  const plan = planFolder(await native().listFolder(root));
  const skipped = plan.skipped.map((e) => e.name);
  if (!plan.chapters.length) {
    throw new FriendlyError('No chapters were found in this folder. It should have a subfolder of images, a PDF or a text file for each chapter.');
  }
  const name = nameFromUri(root);
  const [first] = plan.chapters;
  if (plan.chapters.length === 1 && first.kind === 'pdf') {
    // A folder with one PDF in it is that PDF: it is split like any other.
    const [file] = first.files;
    return { ...(await pdfDraft(file.uri, file.name, file.size, root)), skipped };
  }

  const pdfs = plan.chapters.filter((c) => c.kind === 'pdf');
  const pdfPages: Record<string, number> = {};
  const chars: number[] = [];
  const unreadable = new Set<FolderChapter>();
  for (const [i, c] of pdfs.entries()) {
    onReading(i, pdfs.length);
    const [file] = c.files;
    try {
      const info = await native().pdfInfo(file.uri);
      if (!info.pages) throw new Error('No pages');
      pdfPages[file.uri] = info.pages;
      chars.push(...info.chars);
    } catch {
      unreadable.add(c);
      skipped.push(file.name);
    }
  }
  const chapters = plan.chapters.filter((c) => !unreadable.has(c));
  if (!chapters.length) throw new FriendlyError('None of the PDFs in this folder could be read. They may be damaged or protected by a password.');
  const kinds = new Set(chapters.map((c) => c.kind));
  // Images can only be pages. With text files or PDFs only, it is a novel if that is what the PDFs look like.
  const as: ReadAs = kinds.has('images') ? 'pages' : kinds.has('text') || looksLikeText(chars) ? 'text' : 'pages';
  return {
    from: 'folder',
    title: titleFromName(name),
    as,
    // With images it is a comic, and a text file next to them is only a note.
    canSwitch: !kinds.has('images') && canRead(chapters, 'pages') && (kinds.has('text') || chars.some((n) => n > 0)),
    skipped,
    originals: root,
    chapters,
    ...(plan.cover ? { cover: plan.cover } : {}),
    pdfPages,
  };
}

/** The chapters a draft gives when read that way. `pages` is not known for text files. */
export function draftChapters(draft: ImportDraft, as: ReadAs): { name: string; pages?: number }[] {
  if (draft.from === 'pdf') return draft.parts.map((p) => ({ name: p.name, pages: p.count }));
  return chaptersFor(draft.chapters, as).map((c) => ({
    name: c.name,
    ...(c.kind === 'images' ? { pages: c.files.length } : c.kind === 'pdf' ? { pages: draft.pdfPages[c.files[0].uri] } : {}),
  }));
}

/** Files left out when reading that way: those that aren't chapters, and chapters that can't be read like that. */
export function draftSkipped(draft: ImportDraft, as: ReadAs): string[] {
  if (draft.from === 'pdf') return draft.skipped;
  const used = new Set(chaptersFor(draft.chapters, as));
  return [...draft.skipped, ...draft.chapters.filter((c) => !used.has(c)).map((c) => (c.kind === 'images' ? c.name : c.files[0].name))];
}

type Hooks = {
  /** Called before anything is copied, with the folder the copies go to. */
  onStart: (seriesKey: string, dir: string) => Promise<unknown>;
  /** Counts chapters, or bytes for a PDF. */
  onProgress: (done: number, total: number) => void;
};

/**
 * Copies a draft's files to where downloads are kept (`folder`, or the app's storage) and returns the new title. If
 * anything can't be copied, everything copied so far is deleted again.
 */
export async function saveDraft(draft: ImportDraft, choice: ImportChoice, folder: Folder | null, hooks: Hooks): Promise<DownloadedSeries> {
  const { copyFile: copyNow, pdfPage } = methods();
  // Once something fails nothing new is started, and what is still being copied is waited for before it is all deleted.
  let failed = false;
  const running = new Set<Promise<unknown>>();
  const track = async <T,>(work: () => Promise<T>): Promise<T> => {
    if (failed) throw new Error('Stopped');
    const p = work();
    running.add(p);
    try {
      return await p;
    } finally {
      running.delete(p);
    }
  };
  const copyFile = (from: string, size: number, dir: string, name: string) => track(() => copyNow(from, size, dir, name));
  const series = importedSeries(choice.title, choice.category, choice.as);
  const home = folder ? await seriesFolder(folder.uri, series) : seriesDir(series.key);
  try {
    await hooks.onStart(series.key, home);
    let chapters: DownloadedChapter[];
    const ts = Date.now();
    /** Where a copied file is, the way a downloaded chapter keeps it. */
    const at = (uris: string[], dir?: string) => ({ files: uris.map(nameOf), ...(folder ? { uris, ...(dir ? { dir } : {}) } : {}) });

    if (draft.from === 'pdf') {
      const { uri, size } = draft.pdf;
      hooks.onProgress(0, Math.max(size, 0));
      const sub = localImport!.addListener('onCopyProgress', (e) => {
        if (e.from === uri) hooks.onProgress(e.done, Math.max(size, e.done));
      });
      try {
        const saved = await copyFile(uri, size, home, 'book.pdf');
        chapters = draft.parts.map((p, i) => ({ id: String(i + 1), name: p.name, ts, ...at([saved]), pdf: { from: p.from, count: p.count, shared: true } }));
      } finally {
        sub.remove();
      }
    } else {
      const list = chaptersFor(draft.chapters, choice.as);
      let done = 0;
      hooks.onProgress(0, list.length);
      chapters = await mapLimit(list, CHAPTERS_AT_ONCE, async (c, i) => {
        const chapter: Chapter = { id: String(i + 1), name: c.name };
        const dir = folder ? await track(() => newChapterFolder(home, chapter)) : chapterDir(series.key, chapter.id, true);
        // Named by position: plain names are safe on every storage, and keep the order.
        const nameAt = (n: number) =>
          c.kind === 'images' ? `${String(n + 1).padStart(3, '0')}.${extOf(c.files[n].name)}` : c.kind === 'pdf' ? 'chapter.pdf' : 'chapter.txt';
        const uris = await mapLimit(c.files, FILES_AT_ONCE, (f, n) => copyFile(f.uri, f.size, dir, nameAt(n)));
        hooks.onProgress(++done, list.length);
        return { ...chapter, ts, ...at(uris, dir), ...(c.kind === 'pdf' ? { pdf: { from: 0, count: draft.pdfPages[c.files[0].uri] } } : {}) };
      });
    }

    const cover = await saveCover().catch(() => undefined);
    return { series, ...(cover ? { cover } : {}), ...(folder ? { dir: home } : {}), chapters };
  } catch (e) {
    failed = true;
    await Promise.allSettled([...running]);
    await removeDir(home);
    throw e;
  } finally {
    await clearWork();
  }

  /** The cover image in the folder, or else the first page. A title without one shows its first letter. */
  async function saveCover(): Promise<string | undefined> {
    let made: string;
    if (draft.from === 'folder' && (draft.cover || draft.chapters[0].kind === 'images')) {
      const image = draft.cover ?? draft.chapters[0].files[0];
      made = await copyFile(image.uri, image.size, WORK, `cover.${extOf(image.name)}`);
    } else {
      const pdf = draft.from === 'pdf' ? draft.pdf.uri : draft.chapters.find((c) => c.kind === 'pdf')?.files[0].uri;
      if (!pdf) return undefined;
      made = `${WORK}cover.jpg`;
      await pdfPage(pdf, 0, COVER_WIDTH, made);
    }
    if (folder) return (await saveCoverToFolder(folder.uri, series, made)).uri;
    return copyFile(made, -1, home, nameOf(made));
  }
}

/** The native calls used while saving, bound to the module. */
function methods() {
  const m = native();
  return { copyFile: m.copyFile.bind(m), pdfPage: m.pdfPage.bind(m) };
}

/** A copied file's name, whether it is in the app's storage or in a picked folder. */
const nameOf = (uri: string) => (uri.startsWith('file:') ? decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1)) : nameFromUri(uri));

/** Deletes a folder's imported files, now that they are saved. Returns how many could not be deleted. */
export async function removeOriginals(draft: ImportDraft, as: ReadAs): Promise<number> {
  if (!draft.originals) return 0;
  const files =
    draft.from === 'pdf'
      ? [draft.pdf.original]
      : [...chaptersFor(draft.chapters, as).flatMap((c) => c.files.map((f) => f.uri)), ...(draft.cover ? [draft.cover.uri] : [])];
  // The PDF that was being read is one of them.
  await native().pdfClose().catch(() => {});
  return native().deleteFrom(draft.originals, files).catch(() => files.length);
}

const clearWork = () => removeDir(WORK);

/** Forgets a draft that isn't going to be imported. */
export async function dropDraft() {
  await localImport?.pdfClose().catch(() => {});
  await clearWork();
}
