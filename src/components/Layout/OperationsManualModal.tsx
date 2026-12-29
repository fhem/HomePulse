import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Search,
  X,
} from 'lucide-react';
import { formatVersionBadge, isSafeHttpUrl } from '../../config/runtimeConfig';
import {
  filterManualSections,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListBlock,
} from '../../lib/docs/markdown';
import { getOperationsManual } from '../../lib/docs/operationsManual';
import { useSettingsStore } from '../../store/useSettingsStore';

interface OperationsManualModalProps {
  open: boolean;
  initialSection?: string | null;
  onClose: () => void;
}

const HEADING_DOM_PREFIX = 'manual-sec-';

function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }

  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      return Promise.resolve(document.execCommand('copy'));
    } catch {
      return Promise.resolve(false);
    } finally {
      document.body.removeChild(textarea);
    }
  }

  return Promise.resolve(false);
}

function ManualCodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyTextToClipboard(code).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="manual-code-wrap">
      <div className="manual-code-bar">
        <span className="manual-code-lang mono">{language || 'text'}</span>
        <button
          type="button"
          className="btn btn-sm manual-copy-btn"
          onClick={handleCopy}
          title="Copy code snippet"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="code-block manual-code-pre">{code}</pre>
    </div>
  );
}

export function OperationsManualModal({
  open,
  initialSection = null,
  onClose,
}: OperationsManualModalProps) {
  const appVersion = useSettingsStore((s) => s.appVersion);
  const manual = useMemo(() => getOperationsManual(), []);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeSectionId, setActiveSectionId] = useState<string>(
    manual.toc[0]?.id ?? ''
  );

  const contentRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const filteredSections = useMemo(
    () => filterManualSections(manual.sections, searchQuery),
    [manual.sections, searchQuery]
  );

  const matchingSectionIds = useMemo(
    () => new Set(filteredSections.map((s) => s.id)),
    [filteredSections]
  );

  const visibleToc = useMemo(() => {
    if (!searchQuery.trim()) return manual.toc;
    return manual.toc.filter((item) => matchingSectionIds.has(item.id));
  }, [manual.toc, searchQuery, matchingSectionIds]);

  const scrollToHeading = useCallback((slug: string) => {
    const container = contentRef.current;
    if (!container) return;
    const escapedSlug = slug.replace(/^#/, '');
    const safeSelectorVal =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(escapedSlug)
        : escapedSlug.replace(/["\\]/g, '\\$&');
    const target = container.querySelector<HTMLElement>(
      `[data-manual-anchor="${safeSelectorVal}"]`
    );
    if (!target) return;

    setActiveSectionId(escapedSlug);
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleAnchorNavigation = useCallback(
    (slug: string) => {
      const clean = slug.replace(/^#/, '');
      if (searchQuery.trim() && !matchingSectionIds.has(clean)) {
        setSearchQuery('');
        window.requestAnimationFrame(() => scrollToHeading(clean));
        return;
      }
      scrollToHeading(clean);
    },
    [searchQuery, matchingSectionIds, scrollToHeading]
  );

  // Reset scroll / jump to requested section when modal opens
  useEffect(() => {
    if (!open) return;
    if (initialSection) {
      setSearchQuery('');
      const timer = window.setTimeout(() => {
        scrollToHeading(initialSection);
      }, 30);
      return () => window.clearTimeout(timer);
    }
    setActiveSectionId(manual.toc[0]?.id ?? '');
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [open, initialSection, manual.toc, scrollToHeading]);

  // Close on Escape (clearing search first if search input is focused and non-empty)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (
          document.activeElement === searchInputRef.current &&
          searchQuery.trim()
        ) {
          e.preventDefault();
          setSearchQuery('');
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, searchQuery]);

  // Update active ToC highlight while scrolling the document pane
  const handleContentScroll = useCallback(() => {
    const container = contentRef.current;
    if (!container) return;
    const headings = container.querySelectorAll<HTMLElement>(
      '[data-manual-toc-level="2"], [data-manual-toc-level="3"]'
    );
    if (headings.length === 0) return;

    const containerTop = container.getBoundingClientRect().top;
    let currentId = headings[0].dataset.manualAnchor || '';
    for (const el of headings) {
      const topOffset = el.getBoundingClientRect().top - containerTop;
      if (topOffset <= 48) {
        currentId = el.dataset.manualAnchor || currentId;
      } else {
        break;
      }
    }
    if (currentId) {
      setActiveSectionId(currentId);
    }
  }, []);

  const renderInline = useCallback(
    (nodes: readonly MarkdownInline[], keyPrefix: string): ReactNode[] =>
      nodes.map((node, idx) => {
        const key = `${keyPrefix}-${idx}`;
        switch (node.type) {
          case 'text':
            return <span key={key}>{node.text}</span>;
          case 'code':
            return (
              <code key={key} className="manual-inline-code mono">
                {node.code}
              </code>
            );
          case 'strong':
            return (
              <strong key={key}>
                {renderInline(node.children, `${key}-s`)}
              </strong>
            );
          case 'em':
            return (
              <em key={key}>{renderInline(node.children, `${key}-e`)}</em>
            );
          case 'link': {
            if (node.href.startsWith('#')) {
              return (
                <button
                  key={key}
                  type="button"
                  className="manual-anchor-link"
                  onClick={() => handleAnchorNavigation(node.href)}
                >
                  {renderInline(node.children, `${key}-a`)}
                </button>
              );
            }
            if (isSafeHttpUrl(node.href)) {
              return (
                <a
                  key={key}
                  className="about-link"
                  href={node.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {renderInline(node.children, `${key}-ext`)}
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
              );
            }
            // Relative repository path reference (keep safe inside SPA without triggering broken navigation)
            return (
              <span
                key={key}
                className="manual-file-ref"
                title={`Repository file: ${node.href}`}
              >
                <FileText size={11} aria-hidden="true" />
                <span>{renderInline(node.children, `${key}-f`)}</span>
              </span>
            );
          }
        }
      }),
    [handleAnchorNavigation]
  );

  const renderList = useCallback(
    (list: MarkdownListBlock, keyPrefix: string): ReactNode => {
      const ListTag = list.ordered ? 'ol' : 'ul';
      return (
        <ListTag key={keyPrefix} className="manual-list">
          {list.items.map((item, idx) => {
            const itemKey = `${keyPrefix}-li-${idx}`;
            return (
              <li key={itemKey}>
                <div>{renderInline(item.children, `${itemKey}-in`)}</div>
                {item.blocks.map((sub, subIdx) =>
                  sub.type === 'list' ? (
                    renderList(sub, `${itemKey}-sub-${subIdx}`)
                  ) : sub.type === 'code' ? (
                    <ManualCodeBlock
                      key={`${itemKey}-code-${subIdx}`}
                      code={sub.code}
                      language={sub.language}
                    />
                  ) : null
                )}
              </li>
            );
          })}
        </ListTag>
      );
    },
    [renderInline]
  );

  const renderBlock = useCallback(
    (block: MarkdownBlock, key: string): ReactNode => {
      switch (block.type) {
        case 'heading': {
          const domId = `${HEADING_DOM_PREFIX}${block.id}`;
          const content = renderInline(block.children, `${key}-h`);
          const commonProps = {
            id: domId,
            'data-manual-anchor': block.id,
            'data-manual-toc-level':
              block.level === 2 || block.level === 3 ? block.level : undefined,
            className: `manual-h${block.level}`,
          };
          switch (block.level) {
            case 1:
              return <h1 key={key} {...commonProps}>{content}</h1>;
            case 2:
              return <h2 key={key} {...commonProps}>{content}</h2>;
            case 3:
              return <h3 key={key} {...commonProps}>{content}</h3>;
            case 4:
              return <h4 key={key} {...commonProps}>{content}</h4>;
            case 5:
              return <h5 key={key} {...commonProps}>{content}</h5>;
            case 6:
              return <h6 key={key} {...commonProps}>{content}</h6>;
          }
        }
        case 'paragraph':
          return (
            <p key={key} className="manual-p">
              {renderInline(block.children, `${key}-p`)}
            </p>
          );
        case 'code':
          return (
            <ManualCodeBlock
              key={key}
              code={block.code}
              language={block.language}
            />
          );
        case 'blockquote':
          return (
            <blockquote key={key} className="manual-blockquote">
              {block.paragraphs.map((para, pIdx) => (
                <p key={`${key}-bq-${pIdx}`}>
                  {renderInline(para, `${key}-bq-${pIdx}`)}
                </p>
              ))}
            </blockquote>
          );
        case 'hr':
          return <hr key={key} className="manual-hr" />;
        case 'table':
          return (
            <div key={key} className="manual-table-wrap">
              <table className="manual-table">
                <thead>
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th key={`${key}-th-${hIdx}`}>
                        {renderInline(header, `${key}-th-${hIdx}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={`${key}-tr-${rIdx}`}>
                      {row.map((cell, cIdx) => (
                        <td key={`${key}-td-${rIdx}-${cIdx}`}>
                          {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        case 'list':
          return renderList(block, key);
      }
    },
    [renderInline, renderList]
  );

  if (!open) return null;

  const isFiltering = searchQuery.trim().length > 0;
  const versionLabel = formatVersionBadge(appVersion);

  return (
    <div
      className="modal-backdrop manual-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="operations-manual-title"
      onClick={onClose}
    >
      <div
        className="modal-card manual-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header manual-modal-header">
          <div className="brand-mark" style={{ minWidth: 0 }}>
            <div className="brand-logo" aria-hidden="true">
              <BookOpen size={19} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h2
                id="operations-manual-title"
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span>Operations Manual</span>
                <span
                  className="pill pill-accent mono"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                >
                  {versionLabel}
                </span>
              </h2>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-muted)',
                  marginTop: 2,
                }}
              >
                Prerequisites, Installation, RBAC &amp; Widget Configuration
              </div>
            </div>
          </div>

          <div className="manual-header-actions">
            <div className="manual-search-wrap">
              <Search size={14} className="manual-search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                className="field-input manual-search-input"
                placeholder="Search manual…"
                aria-label="Search Operations Manual"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="manual-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear manual search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn btn-icon"
              onClick={onClose}
              aria-label="Close Operations Manual"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Mobile Section Jump Bar */}
        {visibleToc.length > 0 && (
          <div className="manual-mobile-nav">
            <label
              htmlFor="manual-section-jump"
              className="manual-mobile-nav-label"
            >
              Jump to section
            </label>
            <select
              id="manual-section-jump"
              className="field-select manual-mobile-select"
              value={activeSectionId}
              onChange={(e) => scrollToHeading(e.target.value)}
            >
              {visibleToc.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.level === 3 ? `↳ ${item.text}` : item.text}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Two-Pane Body: Sticky ToC + Scrollable Document */}
        <div className="manual-layout">
          <nav
            className="manual-toc"
            aria-label="Operations Manual Table of Contents"
          >
            <div className="manual-toc-title">
              <span>Contents</span>
              {isFiltering && (
                <span className="pill pill-accent tabular" style={{ padding: '1px 6px', fontSize: 10.5 }}>
                  {filteredSections.length}
                </span>
              )}
            </div>

            <div className="manual-toc-list">
              {visibleToc.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`manual-toc-item level-${item.level} ${
                    activeSectionId === item.id ? 'active' : ''
                  }`}
                  onClick={() => scrollToHeading(item.id)}
                  title={item.text}
                >
                  {item.text}
                </button>
              ))}
              {visibleToc.length === 0 && (
                <div className="manual-toc-empty">No matching sections</div>
              )}
            </div>
          </nav>

          <article
            ref={contentRef}
            className="manual-content"
            onScroll={handleContentScroll}
          >
            {isFiltering && (
              <div className="manual-filter-banner">
                <span>
                  Showing <strong>{filteredSections.length}</strong> matching
                  section{filteredSections.length === 1 ? '' : 's'} for &ldquo;
                  {searchQuery.trim()}&rdquo;
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setSearchQuery('')}
                >
                  Show Full Manual
                </button>
              </div>
            )}

            {filteredSections.length === 0 ? (
              <div className="empty-state" style={{ padding: '36px 20px' }}>
                <BookOpen size={26} color="var(--text-muted)" />
                <div style={{ fontWeight: 600 }}>
                  No manual sections matched &ldquo;{searchQuery.trim()}&rdquo;
                </div>
                <div
                  style={{
                    fontSize: 13,
                    color: 'var(--text-secondary)',
                    maxWidth: 400,
                  }}
                >
                  Try searching for keywords such as{' '}
                  <code className="mono">mosquitto</code>,{' '}
                  <code className="mono">oidc</code>,{' '}
                  <code className="mono">mqttSubscribe</code>,{' '}
                  <code className="mono">thermostat</code>, or{' '}
                  <code className="mono">roommate</code>.
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setSearchQuery('')}
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="manual-doc-body">
                {filteredSections.map((section) => (
                  <section
                    key={section.id}
                    className="manual-section"
                    data-manual-section={section.id}
                  >
                    {section.blocks.map((block, bIdx) =>
                      renderBlock(block, `${section.id}-${bIdx}`)
                    )}
                  </section>
                ))}

                <div className="manual-doc-footer">
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Source: <code className="mono">OPERATIONS_MANUAL.md</code>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const el = contentRef.current;
                      if (!el) return;
                      if (typeof el.scrollTo === 'function') {
                        el.scrollTo({ top: 0, behavior: 'smooth' });
                      } else {
                        el.scrollTop = 0;
                      }
                    }}
                  >
                    <ArrowUp size={12} />
                    Back to top
                  </button>
                </div>
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
