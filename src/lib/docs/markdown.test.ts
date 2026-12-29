import { describe, expect, it } from 'vitest';
import {
  filterManualSections,
  parseInlineMarkdown,
  parseMarkdownDocument,
  slugifyHeading,
  type MarkdownBlock,
  type MarkdownInline,
} from './markdown';
import {
  getOperationsManual,
  resolveManualLaunchTarget,
  shouldOpenManualFromUrl,
} from './operationsManual';

function collectInlineLinks(nodes: readonly MarkdownInline[]): string[] {
  const hrefs: string[] = [];
  for (const node of nodes) {
    if (node.type === 'link') {
      hrefs.push(node.href);
      hrefs.push(...collectInlineLinks(node.children));
    } else if (node.type === 'strong' || node.type === 'em') {
      hrefs.push(...collectInlineLinks(node.children));
    }
  }
  return hrefs;
}

function collectBlockLinks(blocks: readonly MarkdownBlock[]): string[] {
  const hrefs: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
        hrefs.push(...collectInlineLinks(b.children));
        break;
      case 'blockquote':
        for (const p of b.paragraphs) hrefs.push(...collectInlineLinks(p));
        break;
      case 'table':
        for (const h of b.headers) hrefs.push(...collectInlineLinks(h));
        for (const r of b.rows) {
          for (const c of r) hrefs.push(...collectInlineLinks(c));
        }
        break;
      case 'list':
        for (const item of b.items) {
          hrefs.push(...collectInlineLinks(item.children));
          hrefs.push(...collectBlockLinks(item.blocks));
        }
        break;
      default:
        break;
    }
  }
  return hrefs;
}

describe('Operations Manual Markdown parser & loader', () => {
  it('generates GFM-compatible heading slugs preserving double hyphens for punctuation', () => {
    expect(slugifyHeading('1.1 Hardware & Client Software Requirements')).toBe(
      '11-hardware--client-software-requirements'
    );
    expect(slugifyHeading('2.2 Eclipse Mosquitto Initial Setup (`mosquitto.conf`, `dynamic-security.json`, ACLs)')).toBe(
      '22-eclipse-mosquitto-initial-setup-mosquittoconf-dynamic-securityjson-acls'
    );
    expect(slugifyHeading('1.5.1 External HTTPS Termination (Browser → HomePulse)')).toBe(
      '151-external-https-termination-browser--homepulse'
    );
  });

  it('parses inline formatting, escaped pipes, and nested links safely', () => {
    const parsed = parseInlineMarkdown(
      'See **[README.md](README.md)** and `printf \\| base64` for *details*.'
    );
    expect(parsed).toEqual([
      { type: 'text', text: 'See ' },
      {
        type: 'strong',
        children: [
          {
            type: 'link',
            href: 'README.md',
            children: [{ type: 'text', text: 'README.md' }],
          },
        ],
      },
      { type: 'text', text: ' and ' },
      { type: 'code', code: 'printf \\| base64' },
      { type: 'text', text: ' for ' },
      { type: 'em', children: [{ type: 'text', text: 'details' }] },
      { type: 'text', text: '.' },
    ]);
  });

  it('parses indented fenced code blocks inside ordered and unordered lists', () => {
    const blocks = parseMarkdownDocument(
      [
        '1. **Verify health:**',
        '   ```sh',
        '   curl -fsS http://127.0.0.1:8080/healthz',
        '   ```',
        '2. **Done.**',
      ].join('\n')
    );

    expect(blocks).toHaveLength(1);
    const list = blocks[0];
    expect(list.type).toBe('list');
    if (list.type === 'list') {
      expect(list.ordered).toBe(true);
      expect(list.items).toHaveLength(2);
      expect(list.items[0].blocks).toEqual([
        {
          type: 'code',
          language: 'sh',
          code: 'curl -fsS http://127.0.0.1:8080/healthz',
        },
      ]);
    }
  });

  it('loads OPERATIONS_MANUAL.md with all 4 top-level sections, valid anchors, and accurate search filtering', () => {
    const manual = getOperationsManual();
    expect(manual.title).toContain('Operations Manual');

    const topLevelHeadings = manual.toc
      .filter((t) => t.level === 2)
      .map((t) => t.text);
    expect(topLevelHeadings).toEqual([
      '1. Prerequisites for Operating HomePulse',
      '2. Installation & Commissioning',
      '3. Initial Administrative Steps',
      '4. Administrative Device Configuration for HomePulse / Properties',
    ]);

    // Ensure every internal #anchor link inside OPERATIONS_MANUAL.md resolves to an existing heading ID
    const allHeadingIds = new Set(
      manual.blocks
        .filter(
          (b): b is Extract<MarkdownBlock, { type: 'heading' }> =>
            b.type === 'heading'
        )
        .map((b) => b.id)
    );
    const anchorLinks = collectBlockLinks(manual.blocks).filter((h) =>
      h.startsWith('#')
    );
    expect(anchorLinks.length).toBeGreaterThan(0);
    for (const anchor of anchorLinks) {
      expect(allHeadingIds.has(anchor.slice(1))).toBe(true);
    }

    // Search filters accurately across sections
    const oidcMatches = filterManualSections(manual.sections, 'keycloak pkce');
    expect(oidcMatches.length).toBeGreaterThan(0);
    expect(oidcMatches.some((s) => s.title.toLowerCase().includes('oidc'))).toBe(
      true
    );

    const widgetMatches = filterManualSections(
      manual.sections,
      'thermostat circular dial'
    );
    expect(widgetMatches.length).toBeGreaterThan(0);

    expect(
      filterManualSections(manual.sections, 'nonexistent-xyz-token-999')
    ).toEqual([]);
  });

  it('detects direct query and hash triggers for opening the Operations Manual', () => {
    expect(shouldOpenManualFromUrl('?manual=1')).toBe(true);
    expect(shouldOpenManualFromUrl('?manual=true')).toBe(true);
    expect(shouldOpenManualFromUrl('?manual=yes')).toBe(true);
    expect(shouldOpenManualFromUrl('', '#manual')).toBe(true);
    expect(resolveManualLaunchTarget('?manual=2-installation--commissioning')).toEqual({
      open: true,
      section: '2-installation--commissioning',
    });
    expect(shouldOpenManualFromUrl('')).toBe(false);
    expect(shouldOpenManualFromUrl('?manual=0')).toBe(false);
    expect(shouldOpenManualFromUrl('?kiosk=1')).toBe(false);
  });
});
