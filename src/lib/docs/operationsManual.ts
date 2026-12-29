import operationsManualRaw from '../../../OPERATIONS_MANUAL.md?raw';
import {
  extractManualToc,
  groupBlocksIntoSections,
  parseMarkdownDocument,
  stripMarkdownTocBlock,
  type ManualSection,
  type ManualTocItem,
  type MarkdownBlock,
} from './markdown';

export const OPERATIONS_MANUAL_RAW: string = operationsManualRaw;

export interface ParsedOperationsManual {
  raw: string;
  title: string;
  blocks: MarkdownBlock[];
  toc: ManualTocItem[];
  sections: ManualSection[];
}

export interface ManualLaunchTarget {
  open: boolean;
  section: string | null;
}

let cachedManual: ParsedOperationsManual | null = null;

/**
 * Returns the parsed HomePulse Operations Manual sourced directly from
 * `OPERATIONS_MANUAL.md` at build time (single source of truth, available
 * offline and before authentication).
 */
export function getOperationsManual(): ParsedOperationsManual {
  if (cachedManual) return cachedManual;

  const allBlocks = parseMarkdownDocument(OPERATIONS_MANUAL_RAW);
  const titleBlock = allBlocks.find(
    (b): b is Extract<MarkdownBlock, { type: 'heading' }> =>
      b.type === 'heading' && b.level === 1
  );
  // Drop the top-level H1 (shown in the modal header) and raw markdown ToC
  const bodyBlocks = stripMarkdownTocBlock(
    allBlocks.filter((b) => b !== titleBlock)
  );
  const toc = extractManualToc(bodyBlocks);
  const sections = groupBlocksIntoSections(bodyBlocks);

  cachedManual = {
    raw: OPERATIONS_MANUAL_RAW,
    title: titleBlock?.text || 'HomePulse — Operations Manual',
    blocks: bodyBlocks,
    toc,
    sections,
  };
  return cachedManual;
}

/**
 * Resolves URL query/hash triggers that open the Operations Manual immediately
 * (even before authentication):
 *   - `/?manual=1`, `/?manual=true`, `/?manual=yes`, or `#manual`
 *   - `/?manual=<section-slug>` (e.g. `/?manual=2-installation--commissioning`)
 */
export function resolveManualLaunchTarget(
  search: string,
  hash = ''
): ManualLaunchTarget {
  const params = new URLSearchParams(
    search.startsWith('?') ? search : `?${search}`
  );
  const raw = params.get('manual');
  if (raw !== null) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || lower === '0' || lower === 'false' || lower === 'no') {
      return { open: false, section: null };
    }
    if (lower === '1' || lower === 'true' || lower === 'yes') {
      return { open: true, section: null };
    }
    return { open: true, section: trimmed };
  }

  const cleanHash = hash.trim().toLowerCase();
  if (cleanHash === '#manual') {
    return { open: true, section: null };
  }
  return { open: false, section: null };
}

export function shouldOpenManualFromUrl(search: string, hash = ''): boolean {
  return resolveManualLaunchTarget(search, hash).open;
}
