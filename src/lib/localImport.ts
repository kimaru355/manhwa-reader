import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import type { Entry, OutlineItem } from './importPlan';

type Events = { onCopyProgress(event: { from: string; done: number }): void };

declare class LocalImportModule extends NativeModule<Events> {
  /** Everything in a picked folder, with subfolders' contents inside them. */
  listFolder(folder: string): Promise<Entry[]>;
  /**
   * Copies a file into a folder (a picked one, or one in the app's storage) and returns the copy's address. Fails, and
   * leaves nothing behind, unless the copy is complete. `size` is -1 when not known.
   */
  copyFile(from: string, size: number, folder: string, name: string): Promise<string>;
  /** Deletes these files from a folder, and the folders left empty by that. Returns how many it couldn't delete. */
  deleteFrom(folder: string, files: string[]): Promise<number>;
  /** `chars`: characters on each of a few pages from all over the PDF. */
  pdfInfo(uri: string): Promise<{ pages: number; outline: OutlineItem[]; chars: number[] }>;
  /** The text of each page. `from` is 0-based. */
  pdfText(uri: string, from: number, count: number): Promise<string[]>;
  /** Draws a page (0-based) as a JPEG `width` pixels wide into the file `dest`. */
  pdfPage(uri: string, page: number, width: number, dest: string): Promise<void>;
  pdfClose(): Promise<void>;
  /** A text file's contents, whatever common encoding it is in. */
  readText(uri: string): Promise<string>;
}

/**
 * The app's own native module (modules/local-import). Missing in builds made before it was added, and off Android;
 * then importing isn't offered.
 */
export const localImport = Platform.OS === 'android' ? requireOptionalNativeModule<LocalImportModule>('LocalImport') : null;
