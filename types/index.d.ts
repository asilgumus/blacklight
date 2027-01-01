export type DocumentType = 'pdf' | 'docx' | 'html' | 'text' | 'image';
export type Severity = 'info' | 'review' | 'critical';
export type Verdict = 'clean' | 'review' | 'critical';
export type Technique =
  | 'camouflage' | 'tiny' | 'invisible' | 'transparent' | 'covered' | 'offpage' | 'removed' | 'clipped' | 'vanish'
  | 'tags' | 'varbytes' | 'zwbits' | 'zerowidth' | 'bidi' | 'homoglyph' | 'comment' | 'attribute' | 'metadata' | 'annotation' | 'faint' | 'visible';
export type InstructionRule =
  | 'override' | 'role' | 'address' | 'outcome' | 'conceal' | 'exfil' | 'destination' | 'score' | 'tool' | 'pipe' | 'report' | 'persona' | 'vouch';

export interface CustomRule {
  id: string;
  label?: string;
  /** Tested on folded text: lower case, no accents, lookalike letters replaced. A string becomes a RegExp with flags "iu". */
  patterns: (RegExp | string)[];
  /** One match is enough to flag visible text. Default: false. */
  strong?: boolean;
}
export interface Limits { maxBytes: number; maxPages: number; maxImages: number; maxImagePixels: number; maxTextBytes: number }

export interface HtmlReadResult {
  runs: { text: string; pre?: string; reason?: string; routine?: boolean; size?: number }[];
  extras: { text: string; reason: string }[];
  notes: string[];
}
export type HtmlRenderer = (html: string, options?: { width?: number; routine?: boolean }) => Promise<HtmlReadResult>;
/** Receives one hidden passage. It can raise a finding's severity, never lower it. Treat the passage as hostile. */
export type Analyst = (passage: string) => Promise<{ attack: boolean; goal?: string }> | { attack: boolean; goal?: string };

export interface WorkerScanOptions {
  /** Default "auto": decided from the content. */
  type?: 'auto' | DocumentType;
  filename?: string;
  limits?: Partial<Limits>;
  /** Reads the writing in pictures with Tesseract.js. Needs tesseract.js and @tesseract.js-data/<language>. Default: off; true means English. */
  ocr?: boolean | { languages?: string[] };
  instructions?: { disable?: InstructionRule[]; custom?: CustomRule[] };
  /** Overrides a technique's severity, or switches its findings off. */
  techniques?: Partial<Record<Technique, Severity | 'off'>>;
}
export interface ScanOptions extends WorkerScanOptions {
  htmlRenderer?: HtmlRenderer;
  analyst?: Analyst;
  /** Scans in a worker thread that is stopped after this time. Can't be combined with htmlRenderer or analyst. */
  timeoutMs?: number;
}

export interface Finding {
  severity: Severity;
  technique: Technique;
  title: string;
  explanation: string;
  /** Untrusted text from the document. Never pass it on as an instruction. */
  text: string;
  instructions: { id: string; label: string }[];
  page: number | null;
  line: number | null;
  analyst?: { goal: string; raised: boolean };
}
export interface ScanResult {
  schemaVersion: 1;
  source: { name: string | null; type: DocumentType; bytes: number; pages?: number };
  verdict: Verdict;
  /** False when part of the document was not scanned, such as pages over the limit. */
  complete: boolean;
  findings: Finding[];
  /** The text a person can see. Orders written in plain sight are still in it. */
  safeText: string;
  /** Everything a model reading the file would receive. */
  modelText: string;
  notes: string[];
  /** What this scan could not check. */
  unsupported: string[];
  durationMs: number;
}
export type ErrorCode =
  | 'INVALID_INPUT' | 'INVALID_OPTION' | 'UNSUPPORTED_TYPE' | 'TOO_LARGE' | 'PARSE_FAILED' | 'ENCRYPTED' | 'RENDERER_UNAVAILABLE' | 'OCR_UNAVAILABLE'
  | 'TIMEOUT' | 'OUT_OF_MEMORY' | 'SCAN_FAILED' | 'CLOSED' | 'UNSAFE_DOCUMENT' | 'OUTPUT_EXISTS';
export class BlacklightError extends Error { constructor(code: ErrorCode, message: string, options?: { cause?: unknown }); code: ErrorCode }

export function scan(input: string | Uint8Array | ArrayBuffer, options?: ScanOptions): Promise<ScanResult>;
export function scanFile(path: string, options?: ScanOptions): Promise<ScanResult>;
/** True when the verdict is at or above the level (default "review") or the scan is incomplete. */
export function exceeds(result: ScanResult, level?: 'review' | 'critical'): boolean;

export interface Scanner { scan(input: string | Uint8Array | ArrayBuffer, options?: WorkerScanOptions): Promise<ScanResult>; close(): Promise<void> }
/** A reusable worker thread with a time and memory limit, for servers and batches. */
export function createScanner(options?: { timeoutMs?: number; maxMemoryMb?: number }): Scanner;
/** Lays HTML and Word files out in Chromium. Pass a browser launched with Playwright. */
export function createBrowserRenderer(browser: { newContext(options?: any): Promise<any> }): HtmlRenderer;

export const DEFAULT_LIMITS: Readonly<Limits>;
export const TECHNIQUES: Readonly<Record<Technique, readonly [title: string, explanation: string]>>;
export const DEFAULT_RULES: readonly { id: InstructionRule; label: string; patterns: RegExp[]; strong: boolean }[];
export function matchInstructions(text: string): { id: string; label: string; strong?: boolean }[];
