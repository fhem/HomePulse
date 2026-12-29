export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'code'; code: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'link'; href: string; children: MarkdownInline[] };

export interface MarkdownListItem {
  children: MarkdownInline[];
  blocks: MarkdownBlock[];
}

export interface MarkdownListBlock {
  type: 'list';
  ordered: boolean;
  items: MarkdownListItem[];
}

export type MarkdownBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3 | 4 | 5 | 6;
      id: string;
      text: string;
      children: MarkdownInline[];
    }
  | { type: 'paragraph'; children: MarkdownInline[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'blockquote'; paragraphs: MarkdownInline[][] }
  | { type: 'hr' }
  | {
      type: 'table';
      headers: MarkdownInline[][];
      rows: MarkdownInline[][][];
    }
  | MarkdownListBlock;

export interface ManualTocItem {
  id: string;
  level: 2 | 3;
  text: string;
}

export interface ManualSection {
  id: string;
  level: number;
  title: string;
  blocks: MarkdownBlock[];
  plainText: string;
}

/**
 * Generates GitHub-Flavored Markdown (GFM) compatible heading slugs so internal
 * `#anchor` links in OPERATIONS_MANUAL.md resolve accurately.
 */
export function slugifyHeading(text: string): string {
  const plain = stripInlineMarkdown(text).trim().toLowerCase();
  return plain
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/ /g, '-');
}

/**
 * Strips basic markdown syntax from a string to produce plain searchable text.
 */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\\([|`*_[\]()#+-])/g, '$1');
}

/**
 * Parses inline markdown syntax safely into a React-renderable AST (no HTML
 * string interpolation or dangerouslySetInnerHTML).
 */
export function parseInlineMarkdown(input: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  let i = 0;
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: 'text', text: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // Escaped character (e.g., \| inside GFM table cells)
    if (input[i] === '\\' && i + 1 < input.length) {
      const next = input[i + 1];
      if ('\\`*_{}[]()#+-.!|'.includes(next)) {
        textBuf += next;
        i += 2;
        continue;
      }
    }

    // Inline code span: `...`
    if (input[i] === '`') {
      const end = input.indexOf('`', i + 1);
      if (end !== -1) {
        flushText();
        nodes.push({ type: 'code', code: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Strong emphasis: **...**
    if (input[i] === '*' && input[i + 1] === '*') {
      const end = input.indexOf('**', i + 2);
      if (end !== -1) {
        const inner = input.slice(i + 2, end);
        if (inner.length > 0) {
          flushText();
          nodes.push({
            type: 'strong',
            children: parseInlineMarkdown(inner),
          });
          i = end + 2;
          continue;
        }
      }
    }

    // Link: [label](href)
    if (input[i] === '[') {
      const linkMatch = matchMarkdownLink(input, i);
      if (linkMatch) {
        flushText();
        nodes.push({
          type: 'link',
          href: linkMatch.href,
          children: parseInlineMarkdown(linkMatch.label),
        });
        i = linkMatch.nextIndex;
        continue;
      }
    }

    // Emphasis: *...*
    if (input[i] === '*' && input[i + 1] !== '*') {
      const end = findClosingSingleAsterisk(input, i + 1);
      if (end !== -1) {
        const inner = input.slice(i + 1, end);
        if (inner.length > 0 && !inner.startsWith(' ') && !inner.endsWith(' ')) {
          flushText();
          nodes.push({
            type: 'em',
            children: parseInlineMarkdown(inner),
          });
          i = end + 1;
          continue;
        }
      }
    }

    textBuf += input[i];
    i += 1;
  }

  flushText();
  return nodes;
}

function findClosingSingleAsterisk(input: string, start: number): number {
  let i = start;
  while (i < input.length) {
    if (input[i] === '`') {
      const codeEnd = input.indexOf('`', i + 1);
      if (codeEnd !== -1) {
        i = codeEnd + 1;
        continue;
      }
    }
    if (input[i] === '*') {
      if (input[i + 1] === '*') {
        i += 2;
        continue;
      }
      return i;
    }
    i += 1;
  }
  return -1;
}

function matchMarkdownLink(
  input: string,
  start: number
): { label: string; href: string; nextIndex: number } | null {
  let depth = 0;
  let closeBracket = -1;
  for (let idx = start; idx < input.length; idx++) {
    if (input[idx] === '`') {
      const endCode = input.indexOf('`', idx + 1);
      if (endCode !== -1) {
        idx = endCode;
        continue;
      }
    }
    if (input[idx] === '[') depth += 1;
    else if (input[idx] === ']') {
      depth -= 1;
      if (depth === 0) {
        closeBracket = idx;
        break;
      }
    }
  }
  if (closeBracket === -1 || input[closeBracket + 1] !== '(') return null;

  let parenDepth = 0;
  let closeParen = -1;
  for (let idx = closeBracket + 1; idx < input.length; idx++) {
    if (input[idx] === '(') parenDepth += 1;
    else if (input[idx] === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        closeParen = idx;
        break;
      }
    }
  }
  if (closeParen === -1) return null;

  const label = input.slice(start + 1, closeBracket);
  const href = input.slice(closeBracket + 2, closeParen).trim();
  if (!href) return null;

  return { label, href, nextIndex: closeParen + 1 };
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let buf = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      buf += '|';
      i += 1;
      continue;
    }
    if (trimmed[i] === '|') {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += trimmed[i];
  }
  cells.push(buf.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return (
    cells.length > 0 &&
    cells.every((c) => /^:?-{3,}:?$/.test(c.trim()))
  );
}

interface ParsedListLine {
  indent: number;
  ordered: boolean;
  content: string;
}

function matchListLine(line: string): ParsedListLine | null {
  const unordered = line.match(/^(\s*)[-*+]\s+(.*)$/);
  if (unordered) {
    return {
      indent: unordered[1].length,
      ordered: false,
      content: unordered[2],
    };
  }
  const ordered = line.match(/^(\s*)\d+\.\s+(.*)$/);
  if (ordered) {
    return {
      indent: ordered[1].length,
      ordered: true,
      content: ordered[2],
    };
  }
  return null;
}

function parseListBlock(
  lines: string[],
  startIndex: number,
  baseIndent: number,
  ordered: boolean
): { block: MarkdownListBlock; nextIndex: number } {
  const items: MarkdownListItem[] = [];
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Allow a single blank line only if the next non-blank line continues the same list
      let lookahead = i + 1;
      while (lookahead < lines.length && !lines[lookahead].trim()) {
        lookahead += 1;
      }
      if (lookahead < lines.length) {
        const nextList = matchListLine(lines[lookahead]);
        if (nextList && nextList.indent >= baseIndent) {
          i = lookahead;
          continue;
        }
      }
      break;
    }

    const match = matchListLine(line);
    if (!match) {
      // Check indented fenced code block or continuation text belonging to the previous item
      const leadingSpaces = line.match(/^(\s*)/)?.[1].length ?? 0;
      const trimmedLine = line.trim();
      if (items.length > 0 && leadingSpaces > baseIndent) {
        const fenceMatch = trimmedLine.match(/^```([\w.-]*)\s*$/);
        if (fenceMatch) {
          const language = fenceMatch[1] || '';
          const codeLines: string[] = [];
          i += 1;
          while (i < lines.length && !lines[i].trim().startsWith('```')) {
            const rawCodeLine = lines[i];
            const stripped =
              rawCodeLine.length >= leadingSpaces &&
              rawCodeLine.slice(0, leadingSpaces).trim() === ''
                ? rawCodeLine.slice(leadingSpaces)
                : rawCodeLine;
            codeLines.push(stripped);
            i += 1;
          }
          if (i < lines.length) i += 1; // Skip closing fence
          items[items.length - 1].blocks.push({
            type: 'code',
            language,
            code: codeLines.join('\n'),
          });
          continue;
        }

        const prev = items[items.length - 1];
        const combined = `${inlineToPlainRaw(prev.children)} ${trimmedLine}`;
        prev.children = parseInlineMarkdown(combined);
        i += 1;
        continue;
      }
      break;
    }

    if (match.indent < baseIndent) {
      break;
    }

    if (match.indent > baseIndent) {
      if (items.length === 0) break;
      const nested = parseListBlock(lines, i, match.indent, match.ordered);
      items[items.length - 1].blocks.push(nested.block);
      i = nested.nextIndex;
      continue;
    }

    if (match.ordered !== ordered) {
      break;
    }

    items.push({
      children: parseInlineMarkdown(match.content.trim()),
      blocks: [],
    });
    i += 1;
  }

  return {
    block: { type: 'list', ordered, items },
    nextIndex: i,
  };
}

function inlineToPlainRaw(nodes: MarkdownInline[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.text;
        case 'code':
          return `\`${node.code}\``;
        case 'strong':
          return `**${inlineToPlainRaw(node.children)}**`;
        case 'em':
          return `*${inlineToPlainRaw(node.children)}*`;
        case 'link':
          return `[${inlineToPlainRaw(node.children)}](${node.href})`;
      }
    })
    .join('');
}

/**
 * Parses a GitHub-Flavored Markdown document into structured blocks.
 */
export function parseMarkdownDocument(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  const usedSlugs = new Map<string, number>();

  const uniqueSlug = (rawText: string): string => {
    const base = slugifyHeading(rawText) || 'section';
    const count = usedSlugs.get(base) ?? 0;
    usedSlugs.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([\w.-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // Skip closing fence
      blocks.push({
        type: 'code',
        language,
        code: codeLines.join('\n'),
      });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // ATX Heading (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const rawHeading = headingMatch[2];
      const plainText = stripInlineMarkdown(rawHeading);
      blocks.push({
        type: 'heading',
        level,
        id: uniqueSlug(rawHeading),
        text: plainText,
        children: parseInlineMarkdown(rawHeading),
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const paragraphs: MarkdownInline[][] = [];
      let buf: string[] = [];
      for (const ql of quoteLines) {
        if (!ql.trim()) {
          if (buf.length > 0) {
            paragraphs.push(parseInlineMarkdown(buf.join(' ')));
            buf = [];
          }
        } else {
          buf.push(ql.trim());
        }
      }
      if (buf.length > 0) {
        paragraphs.push(parseInlineMarkdown(buf.join(' ')));
      }
      blocks.push({ type: 'blockquote', paragraphs });
      continue;
    }

    // GFM Pipe Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed).map((cell) =>
        parseInlineMarkdown(cell)
      );
      i += 2;
      const rows: MarkdownInline[][][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        rows.push(
          splitTableRow(rowLine).map((cell) => parseInlineMarkdown(cell))
        );
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Ordered or Unordered List
    const listStart = matchListLine(line);
    if (listStart) {
      const parsed = parseListBlock(lines, i, listStart.indent, listStart.ordered);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph (collect consecutive non-block lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const nextLine = lines[i];
      const nextTrimmed = nextLine.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        nextTrimmed.startsWith('>') ||
        /^(#{1,6})\s+/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        matchListLine(nextLine) !== null ||
        (nextTrimmed.includes('|') &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return blocks;
}

/**
 * Removes the raw markdown "Table of Contents" section when rendered inside the
 * interactive viewer (which renders its own live sticky Table of Contents).
 */
export function stripMarkdownTocBlock(blocks: MarkdownBlock[]): MarkdownBlock[] {
  const out: MarkdownBlock[] = [];
  let skippingToc = false;

  for (const block of blocks) {
    if (
      block.type === 'heading' &&
      block.level === 2 &&
      block.text.trim().toLowerCase() === 'table of contents'
    ) {
      skippingToc = true;
      continue;
    }
    if (skippingToc) {
      if (block.type === 'heading' && block.level <= 2) {
        skippingToc = false;
        out.push(block);
      }
      continue;
    }
    out.push(block);
  }

  // Avoid leading horizontal rules right before the first section
  while (out.length > 0 && out[0].type === 'hr') {
    out.shift();
  }
  return out;
}

export function extractManualToc(blocks: readonly MarkdownBlock[]): ManualTocItem[] {
  const toc: ManualTocItem[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' && (block.level === 2 || block.level === 3)) {
      toc.push({
        id: block.id,
        level: block.level,
        text: block.text,
      });
    }
  }
  return toc;
}

function inlineToSearchText(nodes: readonly MarkdownInline[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
          return n.text;
        case 'code':
          return n.code;
        case 'strong':
        case 'em':
        case 'link':
          return inlineToSearchText(n.children);
      }
    })
    .join('');
}

function listToSearchText(list: MarkdownListBlock): string {
  return list.items
    .map((item) => {
      const sub = item.blocks.map(blockToSearchText).join(' ');
      return `${inlineToSearchText(item.children)} ${sub}`;
    })
    .join(' ');
}

export function blockToSearchText(block: MarkdownBlock): string {
  switch (block.type) {
    case 'heading':
      return block.text;
    case 'paragraph':
      return inlineToSearchText(block.children);
    case 'code':
      return `${block.language} ${block.code}`;
    case 'blockquote':
      return block.paragraphs.map(inlineToSearchText).join(' ');
    case 'table':
      return [
        ...block.headers.map(inlineToSearchText),
        ...block.rows.flat().map(inlineToSearchText),
      ].join(' ');
    case 'list':
      return listToSearchText(block);
    case 'hr':
      return '';
  }
}

/**
 * Splits parsed markdown blocks into searchable sections bounded by headings
 * (level 2 and 3) so instant in-manual search filters cleanly by topic.
 */
export function groupBlocksIntoSections(
  blocks: readonly MarkdownBlock[]
): ManualSection[] {
  const sections: ManualSection[] = [];
  let current: ManualSection | null = null;

  for (const block of blocks) {
    if (block.type === 'heading' && (block.level === 2 || block.level === 3)) {
      if (current) {
        sections.push(current);
      }
      current = {
        id: block.id,
        level: block.level,
        title: block.text,
        blocks: [block],
        plainText: block.text.toLowerCase(),
      };
      continue;
    }

    if (!current) {
      current = {
        id: 'overview',
        level: 1,
        title: 'Overview',
        blocks: [],
        plainText: '',
      };
    }

    current.blocks.push(block);
    const snippet = blockToSearchText(block).toLowerCase();
    if (snippet) {
      current.plainText = current.plainText
        ? `${current.plainText} ${snippet}`
        : snippet;
    }
  }

  if (current) {
    sections.push(current);
  }

  return sections;
}

export function filterManualSections(
  sections: readonly ManualSection[],
  query: string
): ManualSection[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return [...sections];
  return sections.filter((section) =>
    terms.every((term) => section.plainText.includes(term))
  );
}
