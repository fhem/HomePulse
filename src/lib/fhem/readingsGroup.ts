import type { FhemDevice, FhemReading } from '../../types/fhem';
import { getThermostatDeviation, parseNumericReading } from './widgetMapper';

export type ReadingsGroupCellTone =
  | 'default'
  | 'good'
  | 'warn'
  | 'critical'
  | 'accent'
  | 'muted';

export interface ReadingsGroupCellCommand {
  deviceName: string;
  command: string;
  value: string;
}

export interface ReadingsGroupCellSelect {
  deviceName: string;
  command: string;
  currentValue: string;
  options: string[];
}

export interface ReadingsGroupIconSpec {
  name: string;
  color?: string;
}

export interface ReadingsGroupInlineStyle {
  color?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  backgroundColor?: string;
  opacity?: number;
}

export interface ReadingsGroupHeaderCell {
  label: string;
  icon?: ReadingsGroupIconSpec;
  colSpan: number;
  style?: ReadingsGroupInlineStyle;
}

export interface ReadingsGroupCell {
  key: string;
  readingName: string;
  rawValue: string;
  displayValue: string;
  timestamp?: string;
  tone: ReadingsGroupCellTone;
  isBadge: boolean;
  isStatic?: boolean;
  isEmpty?: boolean;
  colSpan?: number;
  icon?: ReadingsGroupIconSpec;
  iconPrefix?: string;
  iconSuffix?: string;
  style?: ReadingsGroupInlineStyle;
  command?: ReadingsGroupCellCommand;
  select?: ReadingsGroupCellSelect;
}

export interface ReadingsGroupRow {
  kind: 'device' | 'section' | 'divider';
  id: string;
  deviceName?: string;
  label: string;
  indentLevel?: number;
  isBold?: boolean;
  nameStyle?: ReadingsGroupInlineStyle;
  nameIcon?: ReadingsGroupIconSpec;
  room?: string;
  existsInStore?: boolean;
  cells: ReadingsGroupCell[];
}

export interface ReadingsGroupMeta {
  headers: string[];
  headerCells: ReadingsGroupHeaderCell[];
  showHeaders: boolean;
  showDeviceNames: boolean;
  showTime: boolean;
  rows: ReadingsGroupRow[];
  matchedDeviceCount: number;
  maxColumns: number;
  rawDef: string;
  usedFallbackReadings: boolean;
}

interface ParsedFhemMap {
  plain: string | null;
  perlBlock: string | null;
  map: Record<string, string>;
}

interface FhemEvalContext {
  DEVICE: string;
  READING: string;
  VALUE: string;
  NUM: number;
  ALIAS: string;
  ROOM: string;
  STATE: string;
  allDevices?: Record<string, FhemDevice>;
  vars?: Record<string, string | number | boolean | null>;
}

// ---------------------------------------------------------------------------
// HTML entity decoding & safe CSS style parsing
// ---------------------------------------------------------------------------

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: '\u00A0',
  deg: '°',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  euro: '€',
  ndash: '–',
  mdash: '—',
  middot: '·',
  plusmn: '±',
  sup2: '²',
  sup3: '³',
  micro: 'µ',
};

export function decodeFhemHtmlText(raw: string): {
  text: string;
  indentLevel: number;
  isBold: boolean;
} {
  if (!raw) return { text: '', indentLevel: 0, isBold: false };

  const isBold = /<\s*(b|strong)\b/i.test(raw);

  // Count leading &nbsp; indentation before stripping/decoding
  const leadingNbspMatch = raw.match(/^(?:&nbsp;|&#160;|&#x0*a0;|\u00A0|\s)+/i);
  let indentLevel = 0;
  if (leadingNbspMatch) {
    const nbspCount =
      (leadingNbspMatch[0].match(/&nbsp;|&#160;|&#x0*a0;|\u00A0/gi) || []).length;
    if (nbspCount >= 2) {
      indentLevel = Math.min(4, Math.max(1, Math.round(nbspCount / 3)));
    }
  }

  let out = raw
    .replace(/<\s*br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  out = out.replace(/&([A-Za-z]+|#\d+|#x[0-9a-fA-F]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    return NAMED_HTML_ENTITIES[entity] ?? full;
  });

  // Trim leading indentation spaces once captured in indentLevel
  if (indentLevel > 0) {
    out = out.replace(/^[\u00A0\s]+/, '');
  }

  return { text: out, indentLevel, isBold };
}

function normalizeRgbColor(r: number, g: number, b: number, raw: string): string {
  // Normalize ultra-bright FHEM neon greens/yellows and deep blues onto theme-aware
  // tokens so dark and light modes both retain crisp contrast.
  if (g >= 210 && r <= 75 && b <= 75) {
    return 'var(--accent-emerald)';
  }
  if (r >= 220 && g >= 220 && b <= 90) {
    return 'var(--accent-amber)';
  }
  if (b >= 215 && r <= 105 && g <= 105) {
    return 'var(--thermo-cold-strong)';
  }
  return raw;
}

export function mapFhemColor(rawColor?: string): string | undefined {
  if (!rawColor) return undefined;
  const clean = rawColor.trim().replace(/^@/, '');
  if (!clean) return undefined;
  const lower = clean.toLowerCase();

  // Map common FHEM CSS color names onto theme-aware accents so dark & light modes stay legible
  const mapped: Record<string, string> = {
    green: 'var(--accent-emerald)',
    lime: 'var(--accent-emerald)',
    limegreen: 'var(--accent-emerald)',
    forestgreen: 'var(--accent-emerald)',
    darkgreen: 'var(--accent-emerald)',
    lightgreen: 'var(--accent-emerald)',
    red: 'var(--accent-rose)',
    crimson: 'var(--accent-rose)',
    darkred: 'var(--accent-rose)',
    tomato: 'var(--accent-rose)',
    orangered: 'var(--accent-orange)',
    orange: 'var(--accent-amber)',
    darkorange: 'var(--accent-orange)',
    yellow: 'var(--accent-amber)',
    darkyellow: 'var(--accent-gold)',
    gold: 'var(--accent-gold)',
    blue: 'var(--accent-sky)',
    dodgerblue: 'var(--accent-sky)',
    deepskyblue: 'var(--accent-sky)',
    steelblue: 'var(--accent-sky)',
    royalblue: 'var(--accent-sky)',
    cyan: 'var(--accent-sky)',
    gray: 'var(--text-muted)',
    grey: 'var(--text-muted)',
    darkgray: 'var(--text-muted)',
    silver: 'var(--text-secondary)',
  };
  if (mapped[lower]) return mapped[lower];

  // Hex color with or without leading `#` (FHEM valueIcon commonly uses `@795CFF`, `@0CFB0C`)
  const hexMatch = clean.match(/^#?([0-9a-fA-F]{6})$/);
  if (hexMatch) {
    const hex = hexMatch[1];
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return normalizeRgbColor(r, g, b, `#${hex}`);
  }
  if (/^#[0-9a-fA-F]{3,8}$/.test(clean)) return clean;

  const rgbMatch = clean.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (rgbMatch[4] === undefined) {
      return normalizeRgbColor(r, g, b, clean);
    }
    return clean;
  }
  return undefined;
}

export function parseFhemStyleString(
  raw?: string | null
): ReadingsGroupInlineStyle | undefined {
  if (!raw || !raw.trim()) return undefined;
  let body = raw.trim();
  const attrMatch = body.match(/style\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  if (attrMatch) {
    body = attrMatch[1] ?? attrMatch[2] ?? '';
  }
  if (!body) return undefined;

  const style: ReadingsGroupInlineStyle = {};
  let hasAny = false;

  for (const decl of body.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;

    if (prop === 'color') {
      const c = mapFhemColor(val);
      if (c) {
        style.color = c;
        hasAny = true;
      }
    } else if (prop === 'font-weight') {
      const lw = val.toLowerCase();
      if (lw === 'bold' || lw === 'bolder' || Number(lw) >= 600) {
        style.fontWeight = 'bold';
        hasAny = true;
      } else if (lw === 'normal' || Number(lw) <= 500) {
        style.fontWeight = 'normal';
        hasAny = true;
      }
    } else if (prop === 'font-style') {
      const ls = val.toLowerCase();
      if (ls === 'italic' || ls === 'normal') {
        style.fontStyle = ls;
        hasAny = true;
      }
    } else if (prop === 'text-align') {
      const la = val.toLowerCase();
      if (la === 'left' || la === 'center' || la === 'right') {
        style.textAlign = la;
        hasAny = true;
      }
    } else if (prop === 'opacity') {
      const num = Number(val);
      if (Number.isFinite(num) && num >= 0 && num <= 1) {
        style.opacity = num;
        hasAny = true;
      }
    }
  }

  return hasAny ? style : undefined;
}

function mergeInlineStyles(
  a?: ReadingsGroupInlineStyle,
  b?: ReadingsGroupInlineStyle
): ReadingsGroupInlineStyle | undefined {
  if (!a) return b;
  if (!b) return a;
  return { ...a, ...b };
}

export interface ResolvedDevStateIcon extends ReadingsGroupIconSpec {
  rawColor?: string;
  command?: string;
}

function parseDevStateIconEntries(
  spec: string,
  stateVal: string
): ResolvedDevStateIcon | null {
  const trimmed = spec.trim();
  if (!trimmed || trimmed.includes('<')) return null;

  const entries = trimmed.split(/\s+/).filter(Boolean);
  for (const entry of entries) {
    const colonIdx = entry.indexOf(':');
    if (colonIdx === -1) {
      const parsed = parseFhemIconSpec(entry);
      if (parsed) {
        const atIdx = entry.indexOf('@');
        return {
          ...parsed,
          rawColor: atIdx !== -1 ? entry.slice(atIdx + 1).trim() : undefined,
        };
      }
      continue;
    }

    const pattern = entry.slice(0, colonIdx).trim();
    const rest = entry.slice(colonIdx + 1);
    const secondColon = rest.indexOf(':');
    const iconPart = (
      secondColon !== -1 ? rest.slice(0, secondColon) : rest
    ).trim();
    const command =
      secondColon !== -1 ? rest.slice(secondColon + 1).trim() || undefined : undefined;

    if (!iconPart) continue;

    // FHEM Perl devStateIcon blocks frequently return catch-all prefixes like
    // `.:icon@color`, `*.:icon@color`, or `.*:icon@color`.
    const isCatchAll =
      pattern === '' ||
      pattern === '.' ||
      pattern === '.*' ||
      pattern === '*.' ||
      pattern === '*';

    let matched = isCatchAll;
    if (!matched) {
      const rx = safeAnchoredRegex(pattern);
      matched = rx
        ? rx.test(stateVal)
        : pattern.toLowerCase() === stateVal.trim().toLowerCase();
    }

    if (matched) {
      const parsed = parseFhemIconSpec(iconPart);
      if (parsed) {
        const atIdx = iconPart.indexOf('@');
        return {
          ...parsed,
          rawColor: atIdx !== -1 ? iconPart.slice(atIdx + 1).trim() : undefined,
          command,
        };
      }
    }
  }

  return null;
}

/**
 * Resolves an FHEM device's `Attributes.devStateIcon` into a structured icon name
 * and theme-aware color. Supports both safe Perl `{ ... }` expressions (including
 * `$name`, `ReadingsVal(...)`, chained ternaries) and static `<regex>:<icon>@<color>`
 * space-separated FHEM rules.
 */
export function resolveDevStateIcon(
  device: FhemDevice,
  allDevices?: Record<string, FhemDevice>
): ResolvedDevStateIcon | null {
  const rawAttr = device.attributes.devStateIcon?.trim();
  if (!rawAttr) return null;

  const stateVal = (
    device.readings.state?.value ??
    device.internalsState ??
    ''
  ).trim();

  if (rawAttr.startsWith('{') && rawAttr.endsWith('}')) {
    const ctx: FhemEvalContext = {
      DEVICE: device.name,
      ALIAS: device.alias,
      ROOM: device.rooms[0] ?? '',
      READING: 'state',
      VALUE: stateVal,
      NUM: parseNumericReading(stateVal) ?? 0,
      STATE: stateVal,
      allDevices: allDevices ?? { [device.name]: device },
      vars: { $name: device.name },
    };
    const evalRes = evalSafeFhemPerl(rawAttr, ctx);
    if (!evalRes.evaluated || !evalRes.value) {
      return null;
    }
    return parseDevStateIconEntries(evalRes.value, stateVal);
  }

  return parseDevStateIconEntries(rawAttr, stateVal);
}

export function parseFhemIconSpec(raw?: string | null): ReadingsGroupIconSpec | undefined {
  if (!raw) return undefined;
  let clean = raw.trim();
  if (!clean) return undefined;
  if (clean.startsWith('%')) {
    clean = clean.slice(1).trim();
  }
  if (!clean) return undefined;

  const atIdx = clean.indexOf('@');
  if (atIdx !== -1) {
    const name = clean.slice(0, atIdx).trim();
    const rawColor = clean.slice(atIdx + 1).trim();
    if (!name) return undefined;
    return {
      name,
      color: mapFhemColor(rawColor),
    };
  }
  return { name: clean };
}

// ---------------------------------------------------------------------------
// Bracket- & quote-aware FHEM attribute hash / Perl block parser
// ---------------------------------------------------------------------------

function readQuotedString(
  src: string,
  start: number
): { value: string; end: number } | null {
  const quote = src[start];
  if (quote !== "'" && quote !== '"') return null;
  let out = '';
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      const next = src[i + 1];
      if (quote === '"' && next === 'n') out += '\n';
      else if (quote === '"' && next === 't') out += '\t';
      else out += next;
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value: out, end: i + 1 };
    }
    out += ch;
    i += 1;
  }
  return { value: out, end: src.length };
}

function readTopLevelHashExpr(
  src: string,
  start: number
): { value: string; end: number } {
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let quote: "'" | '"' | null = null;
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (
      ch === ',' &&
      parenDepth === 0 &&
      braceDepth === 0 &&
      bracketDepth === 0
    ) {
      break;
    }
    i += 1;
  }
  return { value: src.slice(start, i).trim(), end: i };
}

function readBalancedBraces(
  src: string,
  start: number
): { value: string; end: number } | null {
  if (src[start] !== '{') return null;
  let depth = 0;
  let quote: "'" | '"' | null = null;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { value: src.slice(start, i + 1), end: i + 1 };
      }
    }
  }
  return { value: src.slice(start), end: src.length };
}

function hasTopLevelFatArrow(inner: string): boolean {
  let depth = 0;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < inner.length - 1; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '{' || ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === '}' || ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && ch === '=' && inner[i + 1] === '>') {
      return true;
    }
  }
  return false;
}

/**
 * Parses an FHEM `readingsGroup` attribute into either:
 * - `plain`: a direct static string (e.g. `"%ALIAS"`, `"%.1f °C"`)
 * - `perlBlock`: a whole-attribute Perl block (e.g. `"{ ($VALUE > 22) ? 'style=\"color:red\"' : '' }"`)
 * - `map`: a Perl hash `{ key => value, ... }` where values may themselves be Perl blocks `{ ... }`
 *
 * Uses a quote- and brace-aware scanner (never `eval()`).
 */
export function parseFhemAttrMap(raw?: string): ParsedFhemMap {
  if (!raw || !raw.trim()) {
    return { plain: null, perlBlock: null, map: {} };
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return { plain: trimmed, perlBlock: null, map: {} };
  }

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) {
    return { plain: null, perlBlock: null, map: {} };
  }

  // Whole-attribute Perl code block (no top-level `=>` hash entries)
  if (!hasTopLevelFatArrow(inner)) {
    return { plain: null, perlBlock: trimmed, map: {} };
  }

  const map: Record<string, string> = {};
  let i = 0;
  const len = inner.length;

  const skipWsAndCommas = () => {
    while (i < len && /[\s,]/.test(inner[i])) i += 1;
  };

  while (i < len) {
    skipWsAndCommas();
    if (i >= len) break;

    // 1. Read key (quoted or bareword up to `=>`)
    let key: string | null = null;
    if (inner[i] === "'" || inner[i] === '"') {
      const q = readQuotedString(inner, i);
      if (!q) break;
      key = q.value;
      i = q.end;
    } else {
      const start = i;
      while (i < len && !/[\s,=]/.test(inner[i])) {
        if (inner[i] === '=' && inner[i + 1] === '>') break;
        i += 1;
      }
      key = inner.slice(start, i).trim();
    }

    while (i < len && /\s/.test(inner[i])) i += 1;
    if (inner[i] !== '=' || inner[i + 1] !== '>') {
      // Skip until next comma to recover cleanly
      while (i < len && inner[i] !== ',') i += 1;
      continue;
    }
    i += 2; // consume '=>'
    while (i < len && /\s/.test(inner[i])) i += 1;
    if (i >= len) break;

    // 2. Read value (quoted string, concatenated Perl expr, balanced `{...}` block, `sub {...}`, or bare token)
    let value: string | null = null;
    if (inner[i] === "'" || inner[i] === '"') {
      const q = readQuotedString(inner, i);
      if (!q) break;
      let peek = q.end;
      while (peek < len && /\s/.test(inner[peek])) peek += 1;
      if (peek < len && inner[peek] === '.') {
        // Concatenated Perl expression like `" (" . ReadingsVal($DEVICE,$READING,0) . " V)"`
        const expr = readTopLevelHashExpr(inner, i);
        value = `{${expr.value}}`;
        i = expr.end;
      } else {
        value = q.value;
        i = q.end;
      }
    } else if (inner[i] === '{') {
      const b = readBalancedBraces(inner, i);
      if (!b) break;
      value = b.value;
      i = b.end;
    } else if (inner.slice(i, i + 3) === 'sub' && /[\s{]/.test(inner[i + 3] || '')) {
      const braceIdx = inner.indexOf('{', i + 3);
      if (braceIdx !== -1) {
        const b = readBalancedBraces(inner, braceIdx);
        if (b) {
          value = b.value;
          i = b.end;
        }
      } else {
        i += 3;
      }
    } else {
      const expr = readTopLevelHashExpr(inner, i);
      value =
        /[($]/.test(expr.value) && !looksLikePerlBlock(expr.value)
          ? `{${expr.value}}`
          : expr.value;
      i = expr.end;
    }

    if (key && value !== null) {
      map[key] = value;
    }
  }

  return { plain: null, perlBlock: null, map };
}

// ---------------------------------------------------------------------------
// Safe zero-eval interpreter for common FHEM readingsGroup Perl expressions
// ---------------------------------------------------------------------------

function looksLikePerlBlock(value: string): boolean {
  const t = value.trim();
  return t.startsWith('{') && t.endsWith('}') && t.length >= 2;
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let quote: "'" | '"' | null = null;
  let inRegex = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (inRegex) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '/') inRegex = false;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '/' && i >= 2 && /[=~]\s*$/.test(input.slice(Math.max(0, i - 4), i))) {
      inRegex = true;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (
      parenDepth === 0 &&
      braceDepth === 0 &&
      bracketDepth === 0 &&
      input.startsWith(delimiter, i)
    ) {
      parts.push(input.slice(start, i));
      i += delimiter.length - 1;
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function stripOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let quote: "'" | '"' | null = null;
    let enclosesWhole = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') quote = ch;
      else if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          enclosesWhole = false;
          break;
        }
      }
    }
    if (!enclosesWhole) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function interpolatePerlDoubleQuoted(str: string, ctx: FhemEvalContext): string {
  return str
    .replace(/\$VALUE\b|%VALUE/g, ctx.VALUE)
    .replace(/\$NUM\b/g, Number.isFinite(ctx.NUM) ? String(ctx.NUM) : ctx.VALUE)
    .replace(/\$READING\b|%READING/g, ctx.READING)
    .replace(/\$DEVICE\b|%DEVICE|\$name\b/g, ctx.DEVICE)
    .replace(/\$ALIAS\b|%ALIAS/g, ctx.ALIAS)
    .replace(/\$ROOM\b|%ROOM/g, ctx.ROOM)
    .replace(/\$STATE\b/g, ctx.STATE);
}

function isTruthyPerl(val: string | number | boolean | null): boolean {
  if (val === null || val === false || val === undefined) return false;
  if (val === true) return true;
  if (typeof val === 'number') return val !== 0 && !Number.isNaN(val);
  return val !== '' && val !== '0';
}

function findTopLevelTernary(expr: string): { qIdx: number; cIdx: number } | null {
  let parenDepth = 0;
  let braceDepth = 0;
  let qDepth = 0;
  let qIdx = -1;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (parenDepth === 0 && braceDepth === 0) {
      if (ch === '?') {
        if (qIdx === -1) qIdx = i;
        qDepth += 1;
      } else if (ch === ':' && qDepth > 0) {
        qDepth -= 1;
        if (qDepth === 0) {
          return { qIdx, cIdx: i };
        }
      }
    }
  }
  return null;
}

function findTopLevelBinaryOp(
  expr: string,
  ops: readonly string[],
  preferLast = false
): { op: string; idx: number } | null {
  let parenDepth = 0;
  let braceDepth = 0;
  let quote: "'" | '"' | null = null;
  let inRegex = false;
  let best: { op: string; idx: number } | null = null;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (inRegex) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '/') inRegex = false;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '/' && i >= 2 && /[=~]\s*$/.test(expr.slice(Math.max(0, i - 4), i))) {
      inRegex = true;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (parenDepth === 0 && braceDepth === 0) {
      for (const op of ops) {
        if (!expr.startsWith(op, i)) continue;
        // Word operators require whitespace/boundary around them
        if (/^[a-z]+$/i.test(op)) {
          const prev = i > 0 ? expr[i - 1] : ' ';
          const next = i + op.length < expr.length ? expr[i + op.length] : ' ';
          if (/[A-Za-z0-9_]/.test(prev) || /[A-Za-z0-9_]/.test(next)) continue;
        }
        // Avoid matching `.` inside a decimal number like `2.6`
        if (op === '.') {
          const prev = i > 0 ? expr[i - 1] : '';
          const next = i + 1 < expr.length ? expr[i + 1] : '';
          if (/\d/.test(prev) && /\d/.test(next)) continue;
        }
        // Avoid matching unary `+` / `-` (e.g. `-1`, `<= -1`)
        if (op === '+' || op === '-') {
          let p = i - 1;
          while (p >= 0 && /\s/.test(expr[p])) p -= 1;
          if (p < 0 || /[(,=<>!+\-*/?:.&|]/.test(expr[p])) continue;
        }
        if (preferLast) {
          best = { op, idx: i };
          i += op.length - 1;
          break;
        }
        return { op, idx: i };
      }
    }
  }
  return best;
}

type PerlEvalResult =
  | { ok: true; value: string | number | boolean | null }
  | { ok: false };

function evalPerlExpr(rawExpr: string, ctx: FhemEvalContext, depth = 0): PerlEvalResult {
  if (depth > 24) return { ok: false };
  const expr = stripOuterParens(rawExpr);
  if (!expr) return { ok: false };

  // Ternary: cond ? thenExpr : elseExpr
  const tern = findTopLevelTernary(expr);
  if (tern) {
    const condRes = evalPerlExpr(expr.slice(0, tern.qIdx), ctx, depth + 1);
    if (!condRes.ok) return { ok: false };
    return isTruthyPerl(condRes.value)
      ? evalPerlExpr(expr.slice(tern.qIdx + 1, tern.cIdx), ctx, depth + 1)
      : evalPerlExpr(expr.slice(tern.cIdx + 1), ctx, depth + 1);
  }

  // Logical OR
  const orHit = findTopLevelBinaryOp(expr, ['||', 'or']);
  if (orHit) {
    const left = evalPerlExpr(expr.slice(0, orHit.idx), ctx, depth + 1);
    if (!left.ok) return { ok: false };
    if (isTruthyPerl(left.value)) return left;
    return evalPerlExpr(expr.slice(orHit.idx + orHit.op.length), ctx, depth + 1);
  }

  // Logical AND
  const andHit = findTopLevelBinaryOp(expr, ['&&', 'and']);
  if (andHit) {
    const left = evalPerlExpr(expr.slice(0, andHit.idx), ctx, depth + 1);
    if (!left.ok) return { ok: false };
    if (!isTruthyPerl(left.value)) return { ok: true, value: false };
    return evalPerlExpr(expr.slice(andHit.idx + andHit.op.length), ctx, depth + 1);
  }

  // Regex match (=~ / !~)
  const rxHit = findTopLevelBinaryOp(expr, ['=~', '!~']);
  if (rxHit) {
    const left = evalPerlExpr(expr.slice(0, rxHit.idx), ctx, depth + 1);
    if (!left.ok) return { ok: false };
    const rightRaw = expr.slice(rxHit.idx + 2).trim();
    const rxMatch = rightRaw.match(/^(?:m)?\/((?:\\.|[^/])*)\/([ims]*)$/);
    if (!rxMatch) return { ok: false };
    try {
      const rx = new RegExp(rxMatch[1], rxMatch[2].includes('i') ? 'i' : '');
      const matched = rx.test(String(left.value ?? ''));
      return { ok: true, value: rxHit.op === '=~' ? matched : !matched };
    } catch {
      return { ok: false };
    }
  }

  // Comparisons
  const cmpHit = findTopLevelBinaryOp(expr, [
    'eq',
    'ne',
    '==',
    '!=',
    '<=',
    '>=',
    '<',
    '>',
  ]);
  if (cmpHit) {
    const left = evalPerlExpr(expr.slice(0, cmpHit.idx), ctx, depth + 1);
    const right = evalPerlExpr(
      expr.slice(cmpHit.idx + cmpHit.op.length),
      ctx,
      depth + 1
    );
    if (!left.ok || !right.ok) return { ok: false };
    const ls = String(left.value ?? '');
    const rs = String(right.value ?? '');
    const ln = typeof left.value === 'number' ? left.value : parseNumericReading(ls) ?? 0;
    const rn = typeof right.value === 'number' ? right.value : parseNumericReading(rs) ?? 0;

    switch (cmpHit.op) {
      case 'eq':
        return { ok: true, value: ls === rs };
      case 'ne':
        return { ok: true, value: ls !== rs };
      case '==':
        return { ok: true, value: ln === rn };
      case '!=':
        return { ok: true, value: ln !== rn };
      case '<':
        return { ok: true, value: ln < rn };
      case '<=':
        return { ok: true, value: ln <= rn };
      case '>':
        return { ok: true, value: ln > rn };
      case '>=':
        return { ok: true, value: ln >= rn };
      default:
        return { ok: false };
    }
  }

  // String concatenation `.`
  const concatHit = findTopLevelBinaryOp(expr, ['.']);
  if (concatHit) {
    const left = evalPerlExpr(expr.slice(0, concatHit.idx), ctx, depth + 1);
    const right = evalPerlExpr(expr.slice(concatHit.idx + 1), ctx, depth + 1);
    if (!left.ok || !right.ok) return { ok: false };
    return {
      ok: true,
      value: `${left.value ?? ''}${right.value ?? ''}`,
    };
  }

  // Basic arithmetic (+, -, *, /) — left-associative
  const addHit = findTopLevelBinaryOp(expr, ['+', '-'], true);
  if (addHit && addHit.idx > 0) {
    const left = evalPerlExpr(expr.slice(0, addHit.idx), ctx, depth + 1);
    const right = evalPerlExpr(expr.slice(addHit.idx + 1), ctx, depth + 1);
    if (left.ok && right.ok) {
      const ln = typeof left.value === 'number' ? left.value : parseNumericReading(String(left.value ?? ''));
      const rn = typeof right.value === 'number' ? right.value : parseNumericReading(String(right.value ?? ''));
      if (ln !== null && rn !== null) {
        return { ok: true, value: addHit.op === '+' ? ln + rn : ln - rn };
      }
    }
  }

  const mulHit = findTopLevelBinaryOp(expr, ['*', '/'], true);
  if (mulHit && mulHit.idx > 0) {
    const left = evalPerlExpr(expr.slice(0, mulHit.idx), ctx, depth + 1);
    const right = evalPerlExpr(expr.slice(mulHit.idx + 1), ctx, depth + 1);
    if (left.ok && right.ok) {
      const ln = typeof left.value === 'number' ? left.value : parseNumericReading(String(left.value ?? ''));
      const rn = typeof right.value === 'number' ? right.value : parseNumericReading(String(right.value ?? ''));
      if (ln !== null && rn !== null && (mulHit.op === '*' || rn !== 0)) {
        return { ok: true, value: mulHit.op === '*' ? ln * rn : ln / rn };
      }
    }
  }

  // Unary negation `!`
  if (expr.startsWith('!')) {
    const inner = evalPerlExpr(expr.slice(1), ctx, depth + 1);
    if (!inner.ok) return { ok: false };
    return { ok: true, value: !isTruthyPerl(inner.value) };
  }

  // FHEM lookup functions: ReadingsVal, ReadingsNum, AttrVal, InternalVal, Value
  const fhemFnMatch = expr.match(
    /^(ReadingsVal|ReadingsNum|AttrVal|InternalVal|Value)\s*\(([\s\S]*)\)$/
  );
  if (fhemFnMatch) {
    const fnName = fhemFnMatch[1];
    const args = splitTopLevel(fhemFnMatch[2], ',');
    if (fnName === 'Value' && args.length >= 1) {
      const devRes = evalPerlExpr(args[0], ctx, depth + 1);
      if (!devRes.ok) return { ok: false };
      const dev = ctx.allDevices?.[String(devRes.value ?? '')];
      return {
        ok: true,
        value: dev ? (dev.readings.state?.value ?? dev.internalsState ?? '') : '',
      };
    }
    if (args.length >= 2) {
      const devRes = evalPerlExpr(args[0], ctx, depth + 1);
      const keyRes = evalPerlExpr(args[1], ctx, depth + 1);
      const defRes =
        args.length >= 3
          ? evalPerlExpr(args[2], ctx, depth + 1)
          : ({ ok: true, value: '' } as const);
      if (!devRes.ok || !keyRes.ok || !defRes.ok) return { ok: false };

      const devName = String(devRes.value ?? '');
      const keyName = String(keyRes.value ?? '');
      const dev = ctx.allDevices?.[devName];

      let rawFound: string | undefined;
      if (dev) {
        if (fnName === 'ReadingsVal' || fnName === 'ReadingsNum') {
          rawFound = dev.readings[keyName]?.value;
          if (rawFound === undefined) {
            const lower = keyName.toLowerCase();
            for (const [rk, rv] of Object.entries(dev.readings)) {
              if (rk.toLowerCase() === lower) {
                rawFound = rv.value;
                break;
              }
            }
          }
        } else if (fnName === 'AttrVal') {
          rawFound = dev.attributes[keyName];
          if (rawFound === undefined) {
            const lower = keyName.toLowerCase();
            for (const [ak, av] of Object.entries(dev.attributes)) {
              if (ak.toLowerCase() === lower) {
                rawFound = av;
                break;
              }
            }
          }
        } else if (fnName === 'InternalVal') {
          const lk = keyName.toLowerCase();
          if (lk === 'name') rawFound = dev.name;
          else if (lk === 'type') rawFound = dev.type;
          else if (lk === 'state') rawFound = dev.internalsState;
          else if (lk === 'def') rawFound = dev.internalsDef;
        }
      }

      if (fnName === 'ReadingsNum') {
        const parsed = rawFound !== undefined ? parseNumericReading(rawFound) : null;
        if (parsed !== null) return { ok: true, value: parsed };
        const defNum =
          typeof defRes.value === 'number'
            ? defRes.value
            : parseNumericReading(String(defRes.value ?? '')) ?? 0;
        return { ok: true, value: defNum };
      }

      return {
        ok: true,
        value: rawFound !== undefined ? rawFound : defRes.value,
      };
    }
    return { ok: false };
  }

  // int(expr) — commonly used in FHEM valueIcon/valueFormat expressions like int($VALUE/10)*10
  const intMatch = expr.match(/^int\s*\(([\s\S]*)\)$/);
  if (intMatch) {
    const argRes = evalPerlExpr(intMatch[1], ctx, depth + 1);
    if (!argRes.ok) return { ok: false };
    const n =
      typeof argRes.value === 'number'
        ? argRes.value
        : parseNumericReading(String(argRes.value ?? ''));
    if (n === null) return { ok: false };
    return { ok: true, value: Math.trunc(n) };
  }

  // sprintf("fmt", arg)
  const sprintfMatch = expr.match(/^sprintf\s*\(([\s\S]*)\)$/);
  if (sprintfMatch) {
    const args = splitTopLevel(sprintfMatch[1], ',');
    if (args.length >= 2) {
      const fmtRes = evalPerlExpr(args[0], ctx, depth + 1);
      const valRes = evalPerlExpr(args[1], ctx, depth + 1);
      if (fmtRes.ok && valRes.ok) {
        return {
          ok: true,
          value: applySimpleValueFormat(
            String(fmtRes.value ?? ''),
            String(valRes.value ?? '')
          ),
        };
      }
    }
    return { ok: false };
  }

  // Quoted string literals
  if (expr.startsWith("'") && expr.endsWith("'")) {
    const q = readQuotedString(expr, 0);
    if (q && q.end === expr.length) {
      return { ok: true, value: q.value };
    }
  }
  if (expr.startsWith('"') && expr.endsWith('"')) {
    const q = readQuotedString(expr, 0);
    if (q && q.end === expr.length) {
      return { ok: true, value: interpolatePerlDoubleQuoted(q.value, ctx) };
    }
  }

  // Keywords & variables (built-ins + local `my $var` bindings)
  if (expr === 'undef') return { ok: true, value: null };
  if (expr === '$VALUE') return { ok: true, value: ctx.VALUE };
  if (expr === '$NUM') return { ok: true, value: ctx.NUM };
  if (expr === '$READING') return { ok: true, value: ctx.READING };
  if (expr === '$DEVICE' || expr === '$name') return { ok: true, value: ctx.DEVICE };
  if (expr === '$ALIAS') return { ok: true, value: ctx.ALIAS };
  if (expr === '$ROOM') return { ok: true, value: ctx.ROOM };
  if (expr === '$STATE') return { ok: true, value: ctx.STATE };
  if (/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(expr) && ctx.vars && expr in ctx.vars) {
    return { ok: true, value: ctx.vars[expr] };
  }

  // Numeric literal
  if (/^-?\d+(?:\.\d+)?$/.test(expr)) {
    return { ok: true, value: Number(expr) };
  }

  return { ok: false };
}

function splitPostfixConditional(
  stmt: string
): { mainStmt: string; kw: 'if' | 'unless'; cond: string } | null {
  let parenDepth = 0;
  let braceDepth = 0;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < stmt.length; i++) {
    const ch = stmt[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (parenDepth === 0 && braceDepth === 0 && i > 0 && /\s/.test(stmt[i - 1])) {
      const rest = stmt.slice(i);
      const kwMatch = rest.match(/^(if|unless)\s*\(/i);
      if (!kwMatch) continue;
      const openIdx = i + kwMatch[0].length - 1;
      let pDepth = 0;
      let q: "'" | '"' | null = null;
      let closeIdx = -1;
      for (let j = openIdx; j < stmt.length; j++) {
        const c = stmt[j];
        if (q) {
          if (c === '\\') {
            j += 1;
            continue;
          }
          if (c === q) q = null;
          continue;
        }
        if (c === "'" || c === '"') q = c;
        else if (c === '(') pDepth += 1;
        else if (c === ')') {
          pDepth -= 1;
          if (pDepth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx !== -1 && stmt.slice(closeIdx + 1).trim() === '') {
        const mainStmt = stmt.slice(0, i).trim();
        if (mainStmt) {
          return {
            mainStmt,
            kw: kwMatch[1].toLowerCase() as 'if' | 'unless',
            cond: stmt.slice(openIdx + 1, closeIdx),
          };
        }
      }
    }
  }
  return null;
}

type PerlStatementsOutcome =
  | {
      ok: true;
      returned: boolean;
      value: string | null;
      hasValue: boolean;
      explicitUndef: boolean;
    }
  | { ok: false };

function evalPerlStatements(
  body: string,
  ctx: FhemEvalContext,
  depth = 0
): PerlStatementsOutcome {
  if (depth > 16) return { ok: false };
  const rawStmts = splitTopLevel(body, ';')
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawStmts.length === 0) return { ok: false };

  let lastVal: string | null = null;
  let hasValue = false;
  let explicitUndef = false;

  for (const rawStmt of rawStmts) {
    // Block `if (cond) { ... } elsif (cond) { ... } else { ... }`
    if (/^if\s*\(/i.test(rawStmt)) {
      let pos = 0;
      let matchedBranch = false;
      while (pos < rawStmt.length) {
        while (pos < rawStmt.length && /\s/.test(rawStmt[pos])) pos += 1;
        const rest = rawStmt.slice(pos);
        const branchMatch = rest.match(/^(if|elsif|else)\b/i);
        if (!branchMatch) return { ok: false };
        const kw = branchMatch[1].toLowerCase();
        pos += branchMatch[0].length;
        while (pos < rawStmt.length && /\s/.test(rawStmt[pos])) pos += 1;

        let condOk = true;
        if (kw === 'if' || kw === 'elsif') {
          if (rawStmt[pos] !== '(') return { ok: false };
          let pDepth = 0;
          let q: "'" | '"' | null = null;
          const cStart = pos + 1;
          let cEnd = -1;
          for (let j = pos; j < rawStmt.length; j++) {
            const c = rawStmt[j];
            if (q) {
              if (c === '\\') {
                j += 1;
                continue;
              }
              if (c === q) q = null;
              continue;
            }
            if (c === "'" || c === '"') q = c;
            else if (c === '(') pDepth += 1;
            else if (c === ')') {
              pDepth -= 1;
              if (pDepth === 0) {
                cEnd = j;
                break;
              }
            }
          }
          if (cEnd === -1) return { ok: false };
          const condStr = rawStmt.slice(cStart, cEnd);
          pos = cEnd + 1;
          while (pos < rawStmt.length && /\s/.test(rawStmt[pos])) pos += 1;
          if (!matchedBranch) {
            const condRes = evalPerlExpr(condStr, ctx, depth + 1);
            if (!condRes.ok) return { ok: false };
            condOk = isTruthyPerl(condRes.value);
          } else {
            condOk = false;
          }
        }

        const block = readBalancedBraces(rawStmt, pos);
        if (!block) return { ok: false };
        pos = block.end;

        if (!matchedBranch && condOk) {
          matchedBranch = true;
          const res = evalPerlStatements(block.value.slice(1, -1), ctx, depth + 1);
          if (!res.ok) return { ok: false };
          if (res.returned) return res;
          if (res.hasValue) {
            lastVal = res.value;
            hasValue = true;
            explicitUndef = res.explicitUndef;
          }
        }
      }
      continue;
    }

    // Handle postfix conditional (`EXPR if (COND)` / `EXPR unless (COND)`) on any statement
    let stmt = rawStmt;
    const postfix = splitPostfixConditional(rawStmt);
    if (postfix) {
      const condRes = evalPerlExpr(postfix.cond, ctx, depth + 1);
      if (!condRes.ok) return { ok: false };
      const truthy = isTruthyPerl(condRes.value);
      const shouldExec = postfix.kw === 'if' ? truthy : !truthy;
      if (!shouldExec) {
        continue;
      }
      stmt = postfix.mainStmt;
    }

    // Explicit `return EXPR`
    const retMatch = stmt.match(/^return(?:\s+([\s\S]+))?$/i);
    if (retMatch) {
      if (!retMatch[1]) {
        return {
          ok: true,
          returned: true,
          value: null,
          hasValue: true,
          explicitUndef: true,
        };
      }
      const valRes = evalPerlExpr(retMatch[1], ctx, depth + 1);
      if (!valRes.ok) return { ok: false };
      return {
        ok: true,
        returned: true,
        value: valRes.value === null ? null : String(valRes.value),
        hasValue: true,
        explicitUndef: valRes.value === null,
      };
    }

    // Variable declaration or assignment: `my $t = ...`, `$d = 0`, `$VALUE = int($VALUE/10)*10`
    const assignMatch = stmt.match(
      /^(?:my\s+)?(\$[A-Za-z_][A-Za-z0-9_]*)\s*=(?![=~>])\s*([\s\S]+)$/
    );
    if (assignMatch) {
      const varName = assignMatch[1];
      const rhsRes = evalPerlExpr(assignMatch[2], ctx, depth + 1);
      if (!rhsRes.ok) return { ok: false };
      const val = rhsRes.value;
      if (varName === '$VALUE') {
        const strVal = val === null ? '' : String(val);
        ctx.VALUE = strVal;
        ctx.NUM = parseNumericReading(strVal) ?? 0;
      } else {
        if (!ctx.vars) ctx.vars = {};
        ctx.vars[varName] = val;
      }
      lastVal = val === null ? null : String(val);
      hasValue = true;
      explicitUndef = val === null;
      continue;
    }

    // Plain expression statement
    const exprRes = evalPerlExpr(stmt, ctx, depth + 1);
    if (!exprRes.ok) return { ok: false };
    lastVal = exprRes.value === null ? null : String(exprRes.value);
    hasValue = true;
    explicitUndef = exprRes.value === null;
  }

  return { ok: true, returned: false, value: lastVal, hasValue, explicitUndef };
}

type DetailedPerlEvalResult =
  | {
      evaluated: true;
      value: string | null;
      hasValue: boolean;
      explicitUndef: boolean;
    }
  | { evaluated: false };

function evalSafeFhemPerlDetailed(
  block: string,
  ctx: FhemEvalContext
): DetailedPerlEvalResult {
  const trimmed = block.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return { evaluated: false };
  }
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) {
    return { evaluated: true, value: '', hasValue: true, explicitUndef: false };
  }
  const localCtx: FhemEvalContext = {
    ...ctx,
    vars: ctx.vars ? { ...ctx.vars } : {},
  };
  const res = evalPerlStatements(inner, localCtx);
  if (!res.ok) return { evaluated: false };
  return {
    evaluated: true,
    value: res.value,
    hasValue: res.hasValue,
    explicitUndef: res.explicitUndef,
  };
}

/**
 * Safely evaluates common FHEM Perl blocks `{ ... }` without `eval()`.
 * Returns `{ evaluated: true, value }` on success (where `value: null` means Perl `undef`),
 * or `{ evaluated: false }` when the expression uses unsupported Perl constructs so callers
 * can fall back gracefully instead of displaying raw Perl code.
 */
export function evalSafeFhemPerl(
  block: string,
  ctx: FhemEvalContext
): { evaluated: true; value: string | null } | { evaluated: false } {
  const res = evalSafeFhemPerlDetailed(block, ctx);
  if (!res.evaluated) return { evaluated: false };
  return { evaluated: true, value: res.value };
}

function resolveAttrValue(
  rawVal: string | null,
  ctx: FhemEvalContext
): { resolved: boolean; value: string | null; explicitUndef?: boolean } {
  if (rawVal === null) return { resolved: false, value: null };
  if (rawVal.trim() === 'undef') {
    return { resolved: true, value: null, explicitUndef: true };
  }
  if (looksLikePerlBlock(rawVal)) {
    const evalRes = evalSafeFhemPerlDetailed(rawVal, ctx);
    if (evalRes.evaluated) {
      if (!evalRes.hasValue) {
        return { resolved: false, value: null, explicitUndef: false };
      }
      return {
        resolved: true,
        value: evalRes.value,
        explicitUndef: evalRes.explicitUndef,
      };
    }
    return { resolved: false, value: null };
  }
  return { resolved: true, value: rawVal };
}

function lookupAttrMapRaw(
  parsed: ParsedFhemMap,
  deviceName: string,
  readingName: string,
  rawValue?: string,
  rgName?: string
): string | null {
  const candidates: string[] = [];
  if (rawValue !== undefined && rawValue !== '') {
    candidates.push(`${deviceName}.${readingName}.${rawValue}`);
    if (rgName) {
      candidates.push(`${rgName}.${readingName}.${rawValue}`);
    }
    candidates.push(`${readingName}.${rawValue}`);
  }
  candidates.push(`${deviceName}.${readingName}`);
  if (rgName) {
    candidates.push(`${rgName}.${readingName}`);
  }
  candidates.push(readingName);
  candidates.push(deviceName);

  for (const candidate of candidates) {
    if (parsed.map[candidate] !== undefined) {
      return parsed.map[candidate];
    }
  }

  // Case-insensitive exact reading / reading.value fallback
  const lowerCandidates = new Set(candidates.map((c) => c.toLowerCase()));
  for (const [k, v] of Object.entries(parsed.map)) {
    if (lowerCandidates.has(k.toLowerCase())) return v;
  }

  // Regex key support for FHEM valueIcon / valueStyle keys (e.g. `batteryLevel.*`)
  if (rawValue !== undefined && rawValue !== '') {
    const composite = `${readingName}.${rawValue}`;
    for (const [k, v] of Object.entries(parsed.map)) {
      if (/[*+?^$()|[\]\\]/.test(k)) {
        const rx = safeAnchoredRegex(k);
        if (rx && (rx.test(composite) || rx.test(readingName))) {
          return v;
        }
      }
    }
  }

  return parsed.perlBlock ?? parsed.plain;
}

function lookupAttrEvaluated(
  parsed: ParsedFhemMap,
  ctx: FhemEvalContext,
  rgName?: string,
  includeValueInKey = false
): { resolved: boolean; value: string | null; explicitUndef?: boolean } {
  const raw = lookupAttrMapRaw(
    parsed,
    ctx.DEVICE,
    ctx.READING,
    includeValueInKey ? ctx.VALUE : undefined,
    rgName
  );
  return resolveAttrValue(raw, ctx);
}

// ---------------------------------------------------------------------------
// DEF tokenizer & device/reading matching
// ---------------------------------------------------------------------------

/**
 * Tokenizes an FHEM readingsGroup DEF into whitespace-separated entries while
 * keeping `<...>` blocks (e.g. `<Soll neu>`, `<TempList State>`) and `{...}`
 * Perl redirects (e.g. `batteryLevel@{$DEVICE=~s/_Clima//r}`) intact.
 */
export function tokenizeReadingsGroupDef(def: string): string[] {
  const normalized = def.replace(/\\\r?\n/g, ' ');
  const tokens: string[] = [];
  let current = '';
  let angleDepth = 0;
  let braceDepth = 0;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < normalized.length) {
        current += normalized[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if ((ch === "'" || ch === '"') && (braceDepth > 0 || angleDepth > 0)) {
      quote = ch;
      current += ch;
    } else if (ch === '<' && braceDepth === 0) {
      angleDepth += 1;
      current += ch;
    } else if (ch === '>' && braceDepth === 0) {
      angleDepth = Math.max(0, angleDepth - 1);
      current += ch;
    } else if (ch === '{') {
      braceDepth += 1;
      current += ch;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
    } else if (/\s/.test(ch) && angleDepth === 0 && braceDepth === 0) {
      if (current.trim()) {
        tokens.push(current.trim());
      }
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    tokens.push(current.trim());
  }
  return tokens;
}

function splitCommaPreservingEmpty(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let angleDepth = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < input.length) {
        current += input[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if ((ch === "'" || ch === '"') && (braceDepth > 0 || angleDepth > 0)) {
      quote = ch;
      current += ch;
    } else if (ch === '<' && braceDepth === 0) {
      angleDepth += 1;
      current += ch;
    } else if (ch === '>' && braceDepth === 0) {
      angleDepth = Math.max(0, angleDepth - 1);
      current += ch;
    } else if (ch === '{') {
      braceDepth += 1;
      current += ch;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
    } else if (ch === '(') {
      parenDepth += 1;
      current += ch;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
    } else if (
      ch === ',' &&
      angleDepth === 0 &&
      braceDepth === 0 &&
      parenDepth === 0
    ) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts;
}

/**
 * Splits a `<devspec>:<readings>` token on the first `:` that is not part of a
 * FHEM `:FILTER=...` devspec clause and not inside `<...>` or `{...}`.
 */
function splitDevSpecAndReadings(
  token: string
): { devSpec: string; readingList: string } | null {
  let angleDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === '<' && braceDepth === 0) {
      angleDepth += 1;
    } else if (ch === '>' && braceDepth === 0) {
      angleDepth = Math.max(0, angleDepth - 1);
    } else if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === ':' && angleDepth === 0 && braceDepth === 0) {
      const rest = token.slice(i + 1);
      if (/^FILTER=/i.test(rest)) {
        continue;
      }
      const devSpec = token.slice(0, i).trim();
      const readingList = rest.trim();
      if (!devSpec || !readingList) return null;
      return { devSpec, readingList };
    }
  }
  return null;
}

function safeAnchoredRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(`^(?:${pattern})$`, 'i');
  } catch {
    return null;
  }
}

function getDeviceField(device: FhemDevice, field: string): string {
  const lower = field.toLowerCase();
  if (lower === 'type') return device.type;
  if (lower === 'name') return device.name;
  if (lower === 'alias') return device.alias;
  if (lower === 'room') return device.rooms.join(',');
  if (lower === 'group') return device.group;
  if (lower === 'def') return device.internalsDef || '';
  if (lower === 'state') {
    return device.readings.state?.value ?? device.internalsState;
  }
  if (device.attributes[field] !== undefined) return device.attributes[field];
  if (device.readings[field] !== undefined) return device.readings[field].value;
  for (const [k, v] of Object.entries(device.attributes)) {
    if (k.toLowerCase() === lower) return v;
  }
  for (const [k, v] of Object.entries(device.readings)) {
    if (k.toLowerCase() === lower) return v.value;
  }
  return '';
}

function matchesFilterClause(device: FhemDevice, filterExpr: string): boolean {
  const neqIdx = filterExpr.indexOf('!=');
  if (neqIdx !== -1) {
    const field = filterExpr.slice(0, neqIdx).trim();
    const expected = filterExpr.slice(neqIdx + 2).trim();
    const actual = getDeviceField(device, field);
    const rx = safeAnchoredRegex(expected);
    return rx ? !rx.test(actual) : actual.toLowerCase() !== expected.toLowerCase();
  }
  const eqIdx = filterExpr.indexOf('=');
  if (eqIdx !== -1) {
    const field = filterExpr.slice(0, eqIdx).trim();
    const expected = filterExpr.slice(eqIdx + 1).trim();
    const actual = getDeviceField(device, field);
    if (field.toLowerCase() === 'room') {
      const rx = safeAnchoredRegex(expected);
      return device.rooms.some((rm) =>
        rx ? rx.test(rm) : rm.toLowerCase() === expected.toLowerCase()
      );
    }
    const rx = safeAnchoredRegex(expected);
    return rx ? rx.test(actual) : actual.toLowerCase() === expected.toLowerCase();
  }
  return Boolean(getDeviceField(device, filterExpr));
}

function matchDevicesByDevSpec(
  devSpecRaw: string,
  allDevices: Record<string, FhemDevice>,
  selfName: string
): { devices: FhemDevice[]; isWildcard: boolean } {
  const parts = devSpecRaw.split(/:FILTER=/i);
  const baseSpec = parts[0].trim();
  const filterClauses = parts.slice(1).map((c) => c.trim()).filter(Boolean);

  const subSpecs = baseSpec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let isWildcard = filterClauses.length > 0;
  const matched: FhemDevice[] = [];
  const seen = new Set<string>();
  const allList = Object.values(allDevices);

  const pushDevice = (dev: FhemDevice) => {
    if (dev.name === selfName || seen.has(dev.name)) return;
    for (const clause of filterClauses) {
      if (!matchesFilterClause(dev, clause)) return;
    }
    seen.add(dev.name);
    matched.push(dev);
  };

  for (const sub of subSpecs) {
    // Strip optional @alias suffix on devSpec (rare FHEM syntax)
    const cleanSub = sub.split('@')[0].trim();
    if (!cleanSub) continue;

    // Exact device name lookup first
    if (allDevices[cleanSub]) {
      pushDevice(allDevices[cleanSub]);
      continue;
    }

    // Attribute/Internal predicate like TYPE=CUL_HM, room=Wohnzimmer, group=Klima
    const eqIdx = cleanSub.indexOf('=');
    if (eqIdx !== -1) {
      isWildcard = true;
      for (const dev of allList) {
        if (dev.isSystemDevice) continue;
        if (matchesFilterClause(dev, cleanSub)) {
          pushDevice(dev);
        }
      }
      continue;
    }

    // Regex device name match (e.g. .*, wz_.*, .*_Thermostat)
    if (/[.*+?^${}()|[\]\\]/.test(cleanSub)) {
      isWildcard = true;
      const rx = safeAnchoredRegex(cleanSub);
      if (rx) {
        for (const dev of allList) {
          if (dev.isSystemDevice) continue;
          if (rx.test(dev.name)) {
            pushDevice(dev);
          }
        }
      }
    }
  }

  return { devices: matched, isWildcard };
}

/**
 * Resolves FHEM `@otherDevice` or `@{perl}` cross-device reading redirects
 * (commonly used on Homematic `_Clima`/`_Climate` channels to fetch `batteryLevel`
 * or `R-globalBtnLock` from their parent device).
 */
function resolveAtTargetDevice(
  dev: FhemDevice,
  atSpec: string,
  allDevices: Record<string, FhemDevice>
): FhemDevice {
  const clean = atSpec.trim();
  if (!clean) return dev;

  // Direct device name
  if (allDevices[clean]) {
    return allDevices[clean];
  }

  // Simple variable substitution
  const subName = clean.replace(/\$DEVICE|%DEVICE/g, dev.name);
  if (allDevices[subName]) {
    return allDevices[subName];
  }

  // Common Perl substitution pattern: `@{... $DEVICE =~ s/pattern/repl/...}`
  if (clean.startsWith('{') && clean.endsWith('}')) {
    const sMatch = clean.match(/s\/((?:\\.|[^/])*)\/((?:\\.|[^/])*)\/([girm]*)/);
    if (sMatch) {
      try {
        const flags =
          (sMatch[3].includes('g') ? 'g' : '') +
          (sMatch[3].includes('i') ? 'i' : '');
        const candidate = dev.name.replace(new RegExp(sMatch[1], flags), sMatch[2]);
        if (allDevices[candidate]) {
          return allDevices[candidate];
        }
      } catch {
        // Ignore invalid regex
      }
    }

    // Common Homematic parent lookup: `InternalVal($DEVICE,"device",...)` or `$defs{$DEVICE}{device}`
    if (/device|parent/i.test(clean)) {
      const stripped = dev.name.replace(
        /_(Clima|Climate|ClimaTeam|Weather|WindowRec|SwitchTr|Remote|Btn_?\d+)$/i,
        ''
      );
      if (stripped !== dev.name && allDevices[stripped]) {
        return allDevices[stripped];
      }
    }
  }

  return dev;
}

// ---------------------------------------------------------------------------
// Labels, units, formatting, commands, dropdown widgets, and styling
// ---------------------------------------------------------------------------

function prettifyReadingLabel(readingName: string): string {
  const cleaned = readingName
    .replace(/^[?!+$]/, '')
    .replace(/^[ria]:/, '')
    .replace(/@.*$/, '')
    .replace(/:t$/, '');

  const known: Record<string, string> = {
    'measured-temp': 'Temp',
    'desired-temp': 'Target',
    temperature: 'Temp',
    humidity: 'Humidity',
    actuator: 'Valve',
    valveposition: 'Valve',
    controlmode: 'Mode',
    battery: 'Battery',
    batterylevel: 'Battery',
    batterypercent: 'Battery %',
    batterystate: 'Battery',
    contact: 'Contact',
    window: 'Window',
    power: 'Power',
    energy: 'Energy',
    co2: 'CO₂',
    pressure: 'Pressure',
    position: 'Pos',
    pct: 'Level',
    state: 'State',
    lwt: 'Status',
    activity: 'Activity',
    presence: 'Presence',
    motion: 'Motion',
    lux: 'Light',
  };

  const hit = known[cleaned.toLowerCase()];
  if (hit) return hit;

  const unregex = cleaned
    .replace(/\[([A-Za-z])[A-Za-z]\]/g, '$1')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!unregex) return readingName;
  return unregex.charAt(0).toUpperCase() + unregex.slice(1);
}

function inferUnitSuffix(readingName: string, rawValue: string): string {
  if (!/^-?\d+(?:[.,]\d+)?$/.test(rawValue.trim())) {
    return '';
  }
  const key = readingName.toLowerCase();
  if (
    key === 'temperature' ||
    key === 'measured-temp' ||
    key === 'desired-temp' ||
    key === 'desiredtemperature' ||
    key === 'temp' ||
    key === 'dewpoint'
  ) {
    return ' °C';
  }
  if (
    key === 'humidity' ||
    key === 'relhumidity' ||
    key === 'batterypercent' ||
    key === 'battery_level' ||
    key === 'actuator' ||
    key === 'valveposition' ||
    key === 'pct' ||
    key === 'position' ||
    key === 'cloudcover'
  ) {
    return '%';
  }
  if (key === 'batterylevel' || key === 'voltage') {
    return ' V';
  }
  if (key === 'power' || key === 'energy_power' || key === 'current_power') {
    return ' W';
  }
  if (key === 'energy' || key === 'energy_total' || key === 'total_energy') {
    return ' kWh';
  }
  if (key === 'pressure' || key === 'pressure_nn') {
    return ' hPa';
  }
  if (key === 'co2') {
    return ' ppm';
  }
  if (key === 'lux' || key === 'illuminance') {
    return ' lx';
  }
  return '';
}

function applySimpleValueFormat(format: string, rawValue: string): string {
  const num = parseNumericReading(rawValue);
  let out = format.replace(/%%/g, '\u0000');

  const numericSpecRegex = /%([+\- 0]*)(\d*)(?:\.(\d*))?([fFdiu])/g;
  const hasNumericSpec = numericSpecRegex.test(out);
  numericSpecRegex.lastIndex = 0;

  if (num !== null) {
    out = out.replace(
      numericSpecRegex,
      (
        _m,
        flags: string,
        widthStr: string,
        precStr: string | undefined,
        spec: string
      ) => {
        const lowerSpec = spec.toLowerCase();
        let formatted: string;
        if (lowerSpec === 'f') {
          // In Perl/C sprintf: `%.f` or `%1.f` (dot with empty precision) means 0 decimals
          const prec =
            precStr !== undefined
              ? precStr === ''
                ? 0
                : Math.min(6, Number(precStr))
              : 1;
          formatted = num.toFixed(prec);
        } else {
          formatted = String(Math.round(num));
        }

        if (flags.includes('+') && num >= 0 && !formatted.startsWith('+')) {
          formatted = `+${formatted}`;
        }

        const width = widthStr ? Number(widthStr) : 0;
        if (
          width > formatted.length &&
          flags.includes('0') &&
          !flags.includes('-')
        ) {
          const sign =
            formatted.startsWith('-') || formatted.startsWith('+')
              ? formatted[0]
              : '';
          const body = sign ? formatted.slice(1) : formatted;
          formatted = sign + body.padStart(width - sign.length, '0');
        }
        return formatted;
      }
    );
  } else if (hasNumericSpec) {
    return rawValue;
  }

  out = out.replace(/%(-?\d+)?(?:\.(\d+))?s/g, rawValue);
  return out.replace(/\u0000/g, '%');
}

function expandAffixTemplate(rawAffix: string, ctx: FhemEvalContext): string {
  const interpolated = interpolatePerlDoubleQuoted(rawAffix, ctx);
  const formatted = /%[.\d]*[fsdi]|%%/.test(interpolated)
    ? applySimpleValueFormat(interpolated, ctx.VALUE)
    : interpolated;
  return decodeFhemHtmlText(formatted).text;
}

function classifyCellTone(
  readingName: string,
  rawValue: string
): { tone: ReadingsGroupCellTone; isBadge: boolean } {
  const key = readingName.toLowerCase();
  const val = rawValue.trim().toLowerCase();

  if (key === 'battery' || key === 'batterystate') {
    if (val === 'low' || val === 'critical' || val === 'empty' || val === '0') {
      return { tone: 'critical', isBadge: true };
    }
    if (val === 'ok' || val === 'good' || val === '100') {
      return { tone: 'good', isBadge: true };
    }
  }

  if (key === 'batterypercent' || key === 'battery_level') {
    const num = parseNumericReading(rawValue);
    if (num !== null) {
      if (num <= 20) return { tone: 'critical', isBadge: true };
      if (num <= 40) return { tone: 'warn', isBadge: true };
      return { tone: 'good', isBadge: false };
    }
  }

  if (key === 'contact' || key === 'window' || key === 'door') {
    if (val === 'open' || val === 'tilted' || val === '1' || val === 'true') {
      return { tone: 'warn', isBadge: true };
    }
    if (val === 'closed' || val === '0' || val === 'false') {
      return { tone: 'good', isBadge: true };
    }
  }

  if (key === 'lwt' || key === 'activity' || key === 'availability') {
    if (val === 'offline' || val === 'dead') {
      return { tone: 'critical', isBadge: true };
    }
    if (val === 'online' || val === 'alive') {
      return { tone: 'good', isBadge: true };
    }
  }

  if (key === 'motion' || key === 'occupancy') {
    if (val === 'motion' || val === 'on' || val === 'detected' || val === '1') {
      return { tone: 'accent', isBadge: true };
    }
    return { tone: 'muted', isBadge: false };
  }

  if (key === 'presence' || key === 'state') {
    if (val === 'on' || val === 'home' || val === 'present' || val === 'ok') {
      return { tone: 'good', isBadge: true };
    }
    if (val === 'asleep' || val === 'gotosleep') {
      return { tone: 'accent', isBadge: true };
    }
    if (val === 'awoken' || val === 'open' || val === 'tilted') {
      return { tone: 'warn', isBadge: true };
    }
    if (val === 'alarm' || val === 'dead' || val === 'offline' || val === 'error') {
      return { tone: 'critical', isBadge: true };
    }
    if (val === 'off' || val === 'absent' || val === 'gone' || val === 'closed') {
      return { tone: 'muted', isBadge: true };
    }
  }

  if (key === 'co2') {
    const num = parseNumericReading(rawValue);
    if (num !== null && num >= 1200) return { tone: 'warn', isBadge: true };
  }

  if (key === 'humidity' || key === 'relhumidity') {
    const num = parseNumericReading(rawValue);
    if (num !== null && num >= 70) return { tone: 'warn', isBadge: false };
  }

  return { tone: 'default', isBadge: false };
}

function buildSelectOptionsForSetCmd(
  targetDevice: FhemDevice,
  cmdName: string,
  explicitSpec: string
): string[] {
  const cleanSpec = explicitSpec.trim();
  if (cleanSpec) {
    // Handle `slider,min,step,max`
    const sliderMatch = cleanSpec.match(
      /^slider,(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i
    );
    if (sliderMatch) {
      const min = Number(sliderMatch[1]);
      const step = Math.max(0.5, Number(sliderMatch[2]) || 1);
      const max = Number(sliderMatch[3]);
      if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
        const opts: string[] = [];
        const decimals = step < 1 ? 1 : 0;
        const maxSteps = 80;
        for (let v = min, n = 0; v <= max + 0.0001 && n < maxSteps; v += step, n++) {
          opts.push(v.toFixed(decimals));
        }
        return opts;
      }
    }
    if (cleanSpec.toLowerCase() !== 'noarg') {
      return cleanSpec
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  // Fallback to targetDevice.possibleSets[cmdName]
  const setCmd =
    targetDevice.possibleSets[cmdName] ??
    Object.values(targetDevice.possibleSets).find(
      (s) => s.name.toLowerCase() === cmdName.toLowerCase()
    );
  if (setCmd) {
    if (setCmd.options && setCmd.options.length > 0) {
      return setCmd.options;
    }
    if (
      setCmd.type === 'slider' &&
      setCmd.min !== undefined &&
      setCmd.max !== undefined
    ) {
      const step = Math.max(0.5, setCmd.step ?? 1);
      const decimals = step < 1 ? 1 : 0;
      const opts: string[] = [];
      for (
        let v = setCmd.min, n = 0;
        v <= setCmd.max + 0.0001 && n < 80;
        v += step, n++
      ) {
        opts.push(v.toFixed(decimals));
      }
      return opts;
    }
  }

  // Sensible default temperature steps when `desired-temp:` is requested without PossibleSets
  if (/desired-temp|desiredtemperature/i.test(cmdName)) {
    return [
      'off',
      '5.0',
      '12.0',
      '16.0',
      '17.0',
      '18.0',
      '19.0',
      '20.0',
      '20.5',
      '21.0',
      '21.5',
      '22.0',
      '22.5',
      '23.0',
      '24.0',
      '25.0',
    ];
  }

  return [];
}

function parseCommandOrWidget(
  cmdTemplate: string,
  targetDevice: FhemDevice,
  readingName: string,
  rawValue: string
): {
  command?: ReadingsGroupCellCommand;
  select?: ReadingsGroupCellSelect;
} {
  const expanded = cmdTemplate
    .replace(/%DEVICE|\$DEVICE/g, targetDevice.name)
    .replace(/%READING|\$READING/g, readingName)
    .replace(/%VALUE|\$VALUE/g, rawValue)
    .trim();
  if (!expanded) return {};

  // 1. Explicit `set <dev> <cmd> [args...]`
  const setMatch = expanded.match(/^set\s+(\S+)\s+(\S+)(?:\s+(.+))?$/i);
  if (setMatch) {
    const targetName = setMatch[1];
    const firstArg = setMatch[2];
    const rest = (setMatch[3] || '').trim();
    if (!rest) {
      return {
        command: { deviceName: targetName, command: 'state', value: firstArg },
      };
    }
    return {
      command: { deviceName: targetName, command: firstArg, value: rest },
    };
  }

  // 2. FHEMWEB widget syntax: `desired-temp:5.0,12.0,18.0,...` or `desired-temp:`
  const widgetMatch = expanded.match(/^([A-Za-z0-9_.-]+):(.*)$/);
  if (widgetMatch) {
    const cmdName = widgetMatch[1];
    const widgetSpec = widgetMatch[2].trim();

    if (widgetSpec.toLowerCase() === 'noarg') {
      return {
        command: {
          deviceName: targetDevice.name,
          command: 'state',
          value: cmdName,
        },
      };
    }

    const options = buildSelectOptionsForSetCmd(
      targetDevice,
      cmdName,
      widgetSpec
    );
    if (options.length > 0) {
      const currentRaw = (
        targetDevice.readings[cmdName]?.value ||
        rawValue ||
        ''
      ).trim();
      const matchedOpt =
        options.find((o) => o === currentRaw) ??
        options.find((o) => {
          const on = parseNumericReading(o);
          const cn = parseNumericReading(currentRaw);
          return on !== null && cn !== null && Math.abs(on - cn) < 0.01;
        }) ??
        currentRaw;

      const finalOptions =
        matchedOpt && !options.includes(matchedOpt)
          ? [matchedOpt, ...options]
          : options;

      return {
        select: {
          deviceName: targetDevice.name,
          command: cmdName,
          currentValue: matchedOpt || finalOptions[0],
          options: finalOptions,
        },
      };
    }
  }

  // 3. Bare single-word command like `'toggle'`, `'on'`, `'off'`
  if (/^[A-Za-z0-9_-]+$/.test(expanded)) {
    return {
      command: {
        deviceName: targetDevice.name,
        command: 'state',
        value: expanded,
      },
    };
  }

  return {};
}

function parseColSpan(raw?: string | null): number {
  if (!raw) return 1;
  const m = raw.match(/colspan\s*=\s*["']?(\d+)["']?/i);
  if (!m) return 1;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : 1;
}

function lookupCellStyle(
  cellStyleMap: ParsedFhemMap,
  colIndex1: number,
  rowIndex1: number,
  ctx: FhemEvalContext
): ReadingsGroupInlineStyle | undefined {
  const keys = [
    `r:${rowIndex1},c:${colIndex1}`,
    `c:${colIndex1},r:${rowIndex1}`,
    `c:${colIndex1}`,
    `r:${rowIndex1}`,
  ];
  let merged: ReadingsGroupInlineStyle | undefined;
  for (const key of keys) {
    const raw = cellStyleMap.map[key];
    if (raw !== undefined) {
      const res = resolveAttrValue(raw, ctx);
      if (res.resolved && res.value) {
        merged = mergeInlineStyles(merged, parseFhemStyleString(res.value));
      }
    }
  }
  if (!merged && cellStyleMap.plain) {
    merged = parseFhemStyleString(cellStyleMap.plain);
  }
  return merged;
}

function findDeviceReadingForSpec(
  targetDevice: FhemDevice,
  cleanSpec: string,
  sourceKind: 'reading' | 'internal' | 'attribute'
): { key: string; value: string; time?: string } | null {
  if (sourceKind === 'internal') {
    const lower = cleanSpec.toLowerCase();
    if (lower === 'state') {
      return { key: 'STATE', value: targetDevice.internalsState };
    }
    if (lower === 'type') {
      return { key: 'TYPE', value: targetDevice.type };
    }
    if (lower === 'name') {
      return { key: 'NAME', value: targetDevice.name };
    }
    if (lower === 'alias') {
      return { key: 'ALIAS', value: targetDevice.alias };
    }
    return null;
  }

  if (sourceKind === 'attribute') {
    if (targetDevice.attributes[cleanSpec] !== undefined) {
      return { key: cleanSpec, value: targetDevice.attributes[cleanSpec] };
    }
    const lower = cleanSpec.toLowerCase();
    for (const [k, v] of Object.entries(targetDevice.attributes)) {
      if (k.toLowerCase() === lower) return { key: k, value: v };
    }
    return null;
  }

  // Direct reading match
  if (targetDevice.readings[cleanSpec]) {
    const rd: FhemReading = targetDevice.readings[cleanSpec];
    return { key: cleanSpec, value: rd.value, time: rd.time };
  }

  // Case-insensitive exact match
  const lower = cleanSpec.toLowerCase();
  for (const [k, rd] of Object.entries(targetDevice.readings)) {
    if (k.toLowerCase() === lower) {
      return { key: k, value: rd.value, time: rd.time };
    }
  }

  // Regex reading match (e.g. "[Bb]attery", "temp.*")
  if (/[.*+?^${}()|[\]\\]/.test(cleanSpec)) {
    const rx = safeAnchoredRegex(cleanSpec);
    if (rx) {
      for (const [k, rd] of Object.entries(targetDevice.readings)) {
        if (rx.test(k)) {
          return { key: k, value: rd.value, time: rd.time };
        }
      }
    }
  }

  return null;
}

function parseHeaderToken(token: string): ReadingsGroupHeaderCell[] | null {
  if (!token.startsWith('<')) return null;
  const parts = splitCommaPreservingEmpty(token);
  if (parts.length === 0) return null;
  if (!parts.every((p) => p === '' || (p.startsWith('<') && p.endsWith('>')))) {
    return null;
  }
  return parts.map((p) => {
    if (!p || p === '<>') {
      return { label: '', colSpan: 1 };
    }
    const inner = p.slice(1, -1).trim();
    if (inner.startsWith('%')) {
      return {
        label: '',
        icon: parseFhemIconSpec(inner),
        colSpan: 1,
      };
    }
    const decoded = decodeFhemHtmlText(inner);
    return { label: decoded.text.trim(), colSpan: 1 };
  });
}

function formatDeviceRowLabel(
  device: FhemDevice,
  mappingMap: ParsedFhemMap,
  rgName: string
): { label: string; indentLevel: number; isBold: boolean } {
  const ctx: FhemEvalContext = {
    DEVICE: device.name,
    READING: '',
    VALUE: device.readings.state?.value ?? device.internalsState,
    NUM: parseNumericReading(device.readings.state?.value) ?? 0,
    ALIAS: device.alias,
    ROOM: device.rooms[0] || '',
    STATE: device.readings.state?.value ?? device.internalsState,
  };

  let rawMapped: string | null =
    mappingMap.map[device.name] ??
    mappingMap.map[`${device.name}.`] ??
    mappingMap.map['%DEVICE'] ??
    mappingMap.map['%ALIAS'] ??
    mappingMap.map.NAME ??
    null;

  if (rawMapped === null) {
    for (const [k, v] of Object.entries(mappingMap.map)) {
      if (/[*+?^$()|[\]\\]/.test(k)) {
        const rx = safeAnchoredRegex(k);
        if (rx && rx.test(device.name)) {
          rawMapped = v;
          break;
        }
      }
    }
  }

  if (rawMapped === null) {
    rawMapped = mappingMap.perlBlock ?? mappingMap.plain;
  }

  const resolved = resolveAttrValue(rawMapped, ctx);
  const template = resolved.resolved && resolved.value !== null ? resolved.value : null;

  if (template) {
    const expanded = template
      .replace(/%ALIAS|\$ALIAS/g, device.alias)
      .replace(/%DEVICE|\$DEVICE/g, device.name)
      .replace(/%ROOM|\$ROOM/g, device.rooms[0] || '')
      .replace(/%GROUP/g, device.group || '')
      .replace(/%RG/g, rgName);
    const decoded = decodeFhemHtmlText(expanded);
    return {
      label: decoded.text || device.alias,
      indentLevel: decoded.indentLevel,
      isBold: decoded.isBold,
    };
  }

  const decodedAlias = decodeFhemHtmlText(device.alias);
  return {
    label: decodedAlias.text || device.name,
    indentLevel: decodedAlias.indentLevel,
    isBold: decodedAlias.isBold,
  };
}

/**
 * Evaluates an FHEM `readingsGroup` device (`TYPE=readingsGroup`) against the
 * live device dictionary in `useDeviceStore`, faithfully supporting FHEM
 * `33_readingsGroup.pm` DEF syntax, safe Perl expression evaluation in
 * `valueFormat`/`valueSuffix`/`valuePrefix`/`valueStyle`/`valueIcon`/`nameStyle`/`cellStyle`,
 * `valueColumns` colspans, `@device`/`@{perl}` redirects, HTML entity decoding,
 * and interactive `commands` (buttons & dropdown selects).
 */
export function getReadingsGroupMeta(
  rgDevice: FhemDevice,
  allDevices: Record<string, FhemDevice>
): ReadingsGroupMeta {
  const attrs = rgDevice.attributes;
  const rawDef = (rgDevice.internalsDef || '').trim();

  const noHeading = attrs.noheading === '1';
  const noNames = attrs.nonames === '1';
  const showTime = attrs.notime !== '1';
  const sortDevices = attrs.sortDevices === '1';

  const mappingMap = parseFhemAttrMap(attrs.mapping);
  const valuePrefixMap = parseFhemAttrMap(attrs.valuePrefix);
  const valueSuffixMap = parseFhemAttrMap(attrs.valueSuffix);
  const valueFormatMap = parseFhemAttrMap(attrs.valueFormat);
  const valueIconMap = parseFhemAttrMap(attrs.valueIcon);
  const valueStyleMap = parseFhemAttrMap(attrs.valueStyle);
  const nameStyleMap = parseFhemAttrMap(attrs.nameStyle);
  const nameIconMap = parseFhemAttrMap(attrs.nameIcon);
  const cellStyleMap = parseFhemAttrMap(attrs.cellStyle);
  const valueColumnsMap = parseFhemAttrMap(attrs.valueColumns);
  const commandsMap = parseFhemAttrMap(attrs.commands);

  const tokens = rawDef ? tokenizeReadingsGroupDef(rawDef) : [];

  let explicitHeaderCells: ReadingsGroupHeaderCell[] = [];
  const inferredHeaders: string[] = [];
  let specLineCount = 0;
  let firstReadingListSignature: string | null = null;
  let hasHeterogeneousRows = false;
  let hasInlineStaticLabelColumn = false;
  const rows: ReadingsGroupRow[] = [];
  const matchedDeviceNames = new Set<string>();
  let visualRowIndex = 0;

  for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
    const token = tokens[tIdx];

    // Divider <hr> or spacer <br>
    if (/^<hr\s*\/?>$/i.test(token)) {
      rows.push({
        kind: 'divider',
        id: `div-${tIdx}`,
        label: '',
        cells: [],
      });
      continue;
    }
    if (/^<br\s*\/?>$/i.test(token)) {
      continue;
    }

    // Header row (<Col1>,<Col2>,...) or section heading (<Section>)
    const headerCells = parseHeaderToken(token);
    if (headerCells) {
      const nonEmptyLabels = headerCells
        .map((h) => h.label)
        .filter((h) => h.length > 0);
      if (
        headerCells.length >= 2 &&
        explicitHeaderCells.length === 0 &&
        rows.length === 0
      ) {
        explicitHeaderCells = headerCells.map((hc, hIdx) => {
          const colAttr =
            valueColumnsMap.map[hc.label] ??
            valueColumnsMap.map[`<${hc.label}>`] ??
            valueColumnsMap.map[`c:${hIdx + 1}`] ??
            null;
          return {
            ...hc,
            colSpan: parseColSpan(colAttr),
          };
        });
      } else if (nonEmptyLabels.length > 0) {
        rows.push({
          kind: 'section',
          id: `sec-${tIdx}`,
          label: nonEmptyLabels.join(' · '),
          cells: [],
        });
      }
      continue;
    }

    const split = splitDevSpecAndReadings(token);
    if (!split) continue;

    const { devices, isWildcard } = matchDevicesByDevSpec(
      split.devSpec,
      allDevices,
      rgDevice.name
    );

    const readingTokens = splitCommaPreservingEmpty(split.readingList);
    if (readingTokens.length === 0) continue;

    specLineCount += 1;
    const signature = readingTokens.join(',');
    if (firstReadingListSignature === null) {
      firstReadingListSignature = signature;
    } else if (firstReadingListSignature !== signature) {
      hasHeterogeneousRows = true;
    }

    if (sortDevices) {
      devices.sort((a, b) =>
        a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' })
      );
    }

    // Record inferred headers from the first spec with readings
    if (inferredHeaders.length === 0) {
      for (const rt of readingTokens) {
        if (!rt || rt === '<>') {
          inferredHeaders.push('');
        } else if (rt.startsWith('<') && rt.endsWith('>')) {
          const inner = rt.slice(1, -1).trim();
          if (!inner.startsWith('%')) {
            hasInlineStaticLabelColumn = true;
          }
          inferredHeaders.push(
            inner.startsWith('%') ? '' : decodeFhemHtmlText(inner).text.trim()
          );
        } else {
          const base = rt
            .replace(/^[?!+$]/, '')
            .replace(/^[ria]:/, '')
            .replace(/@.*$/, '')
            .replace(/:t$/, '');
          const mappedCol = mappingMap.map[base];
          inferredHeaders.push(
            mappedCol
              ? decodeFhemHtmlText(mappedCol).text.trim()
              : prettifyReadingLabel(base)
          );
        }
      }
    }

    for (const dev of devices) {
      const cells: ReadingsGroupCell[] = [];
      let matchedReadingCount = 0;
      const rowIndex1 = visualRowIndex + (explicitHeaderCells.length > 0 ? 2 : 1);

      for (let rIdx = 0; rIdx < readingTokens.length; rIdx++) {
        const rawSpec = readingTokens[rIdx];
        const colIndex = noNames ? rIdx : rIdx + 1;

        // Empty cell placeholder `<>` or empty comma slot
        if (!rawSpec || rawSpec === '<>') {
          cells.push({
            key: `empty-${rIdx}`,
            readingName: '',
            rawValue: '',
            displayValue: '',
            tone: 'muted',
            isBadge: false,
            isStatic: true,
            isEmpty: true,
          });
          continue;
        }

        // Inline `<...>` token (icon `<%icon>`, virtual command `<sollsetz>`, or static text)
        if (rawSpec.startsWith('<') && rawSpec.endsWith('>')) {
          const inner = rawSpec.slice(1, -1).trim();
          if (inner.startsWith('%')) {
            const icon = parseFhemIconSpec(inner);
            cells.push({
              key: `icon-${rIdx}`,
              readingName: inner,
              rawValue: inner,
              displayValue: '',
              tone: 'default',
              isBadge: false,
              isStatic: true,
              icon,
            });
            continue;
          }

          const virtualKey = inner;
          const virtualCtx: FhemEvalContext = {
            DEVICE: dev.name,
            READING: virtualKey,
            VALUE: dev.readings[virtualKey]?.value ?? dev.readings.state?.value ?? '',
            NUM:
              parseNumericReading(
                dev.readings[virtualKey]?.value ?? dev.readings.state?.value
              ) ?? 0,
            ALIAS: dev.alias,
            ROOM: dev.rooms[0] || '',
            STATE: dev.readings.state?.value ?? dev.internalsState,
            allDevices,
          };

          const cmdRes = lookupAttrEvaluated(
            commandsMap,
            virtualCtx,
            rgDevice.name,
            true
          );
          const cmdParsed =
            cmdRes.resolved && cmdRes.value
              ? parseCommandOrWidget(
                  cmdRes.value,
                  dev,
                  virtualKey,
                  virtualCtx.VALUE
                )
              : {};

          const iconRes = lookupAttrEvaluated(
            valueIconMap,
            virtualCtx,
            rgDevice.name,
            true
          );
          const icon =
            iconRes.resolved && iconRes.value
              ? parseFhemIconSpec(iconRes.value)
              : undefined;

          const colSpan = parseColSpan(
            lookupAttrMapRaw(valueColumnsMap, dev.name, virtualKey, undefined, rgDevice.name)
          );
          const cellStyle = lookupCellStyle(cellStyleMap, colIndex, rowIndex1, virtualCtx);

          if (cmdParsed.select || cmdParsed.command || icon) {
            matchedReadingCount += 1;
            const decodedLabel = decodeFhemHtmlText(virtualKey).text.trim();
            cells.push({
              key: `virtual-${virtualKey}-${rIdx}`,
              readingName: virtualKey,
              rawValue: cmdParsed.select?.currentValue ?? virtualKey,
              displayValue: icon ? '' : decodedLabel,
              tone: 'default',
              isBadge: false,
              isStatic: !cmdParsed.select && !cmdParsed.command,
              colSpan: colSpan > 1 ? colSpan : undefined,
              icon,
              style: cellStyle,
              command: cmdParsed.command,
              select: cmdParsed.select,
            });
            continue;
          }

          const staticText = decodeFhemHtmlText(inner).text.trim();
          cells.push({
            key: `static-${rIdx}`,
            readingName: staticText,
            rawValue: staticText,
            displayValue: staticText,
            tone: 'muted',
            isBadge: false,
            isStatic: true,
            colSpan: colSpan > 1 ? colSpan : undefined,
            style: cellStyle,
          });
          continue;
        }

        let spec = rawSpec;
        let isOptional = false;
        let isForced = false;
        if (spec.startsWith('?')) {
          isOptional = true;
          spec = spec.slice(1);
        } else if (spec.startsWith('!')) {
          isForced = true;
          spec = spec.slice(1);
        }

        let sourceKind: 'reading' | 'internal' | 'attribute' = 'reading';
        if (spec.startsWith('r:')) {
          spec = spec.slice(2);
        } else if (spec.startsWith('i:')) {
          sourceKind = 'internal';
          spec = spec.slice(2);
        } else if (spec.startsWith('a:')) {
          sourceKind = 'attribute';
          spec = spec.slice(2);
        } else if (spec.startsWith('+')) {
          sourceKind = 'internal';
          spec = spec.slice(1);
        } else if (spec.startsWith('$')) {
          sourceKind = 'attribute';
          spec = spec.slice(1);
        }

        let timestampOnly = false;
        if (spec.endsWith(':t')) {
          timestampOnly = true;
          spec = spec.slice(0, -2);
        }

        let targetDev = dev;
        const atIdx = spec.indexOf('@');
        if (atIdx !== -1) {
          const otherSpec = spec.slice(atIdx + 1).trim();
          spec = spec.slice(0, atIdx).trim();
          if (otherSpec) {
            targetDev = resolveAtTargetDevice(dev, otherSpec, allDevices);
          }
        }

        const found = findDeviceReadingForSpec(targetDev, spec, sourceKind);
        if (!found) {
          // Handle `!virtualReading` commands even when reading does not exist on device
          if (isForced) {
            const vCtx: FhemEvalContext = {
              DEVICE: targetDev.name,
              READING: spec,
              VALUE: '',
              NUM: 0,
              ALIAS: targetDev.alias,
              ROOM: targetDev.rooms[0] || '',
              STATE: targetDev.readings.state?.value ?? targetDev.internalsState,
            };
            const cmdRes = lookupAttrEvaluated(commandsMap, vCtx, rgDevice.name, false);
            const cmdParsed =
              cmdRes.resolved && cmdRes.value
                ? parseCommandOrWidget(cmdRes.value, targetDev, spec, '')
                : {};
            if (cmdParsed.select || cmdParsed.command) {
              matchedReadingCount += 1;
              cells.push({
                key: `${spec}-${rIdx}`,
                readingName: spec,
                rawValue: cmdParsed.select?.currentValue ?? '',
                displayValue: spec,
                tone: 'default',
                isBadge: false,
                command: cmdParsed.command,
                select: cmdParsed.select,
              });
              continue;
            }
          }

          cells.push({
            key: `${spec}-${rIdx}`,
            readingName: spec,
            rawValue: '',
            // Optional `?reading` renders blank when absent (like FHEM); required shows '—'
            displayValue: isOptional ? '' : '—',
            tone: 'muted',
            isBadge: false,
            isEmpty: isOptional,
          });
          continue;
        }

        matchedReadingCount += 1;
        const rawVal = timestampOnly ? found.time || '—' : found.value;
        const ctx: FhemEvalContext = {
          DEVICE: targetDev.name,
          READING: found.key,
          VALUE: rawVal,
          NUM: parseNumericReading(rawVal) ?? 0,
          ALIAS: targetDev.alias,
          ROOM: targetDev.rooms[0] || '',
          STATE: targetDev.readings.state?.value ?? targetDev.internalsState,
          allDevices,
        };

        // 1. Evaluate `valueFormat`, `valuePrefix`, `valueSuffix` safely (never leaking Perl code)
        let displayVal = rawVal;
        let formattedValForIcon = rawVal;
        let skipDueToUndef = false;
        let explicitPrefixText = '';
        let explicitSuffixText: string | null = null;

        if (!timestampOnly) {
          const fmtRes = lookupAttrEvaluated(
            valueFormatMap,
            ctx,
            rgDevice.name,
            true
          );
          const prefixRes = lookupAttrEvaluated(
            valuePrefixMap,
            ctx,
            rgDevice.name,
            true
          );
          const suffixRes = lookupAttrEvaluated(
            valueSuffixMap,
            ctx,
            rgDevice.name,
            true
          );

          explicitPrefixText =
            prefixRes.resolved && prefixRes.value !== null
              ? expandAffixTemplate(prefixRes.value, ctx)
              : '';
          explicitSuffixText =
            suffixRes.resolved && suffixRes.value !== null
              ? expandAffixTemplate(suffixRes.value, ctx)
              : null;

          if (fmtRes.resolved) {
            if (fmtRes.value === null && fmtRes.explicitUndef) {
              skipDueToUndef = true;
              displayVal = '';
            } else if (fmtRes.value !== null) {
              const formatted = applySimpleValueFormat(fmtRes.value, rawVal);
              const decodedFmt = decodeFhemHtmlText(formatted).text;
              formattedValForIcon = decodedFmt;
              displayVal =
                decodedFmt === ''
                  ? ''
                  : `${explicitPrefixText}${decodedFmt}${explicitSuffixText ?? ''}`;
            } else {
              const suffix =
                explicitSuffixText !== null
                  ? explicitSuffixText
                  : inferUnitSuffix(found.key, rawVal);
              displayVal = `${explicitPrefixText}${rawVal}${suffix}`;
            }
          } else {
            const suffix =
              explicitSuffixText !== null
                ? explicitSuffixText
                : inferUnitSuffix(found.key, rawVal);
            displayVal = `${explicitPrefixText}${rawVal}${suffix}`;
          }
        }

        // 2. Evaluate `valueIcon` (in FHEM 33_readingsGroup, `valueFormat` transforms
        // `$VALUE` before `valueIcon` lookup, e.g. `batteryLevel` 2.7 -> 75 -> `batteryLevel.75`
        // and `ValvePosition` 42 -> 40 -> `ValvePosition.40`).
        let icon: ReadingsGroupIconSpec | undefined;
        if (!timestampOnly && !skipDueToUndef) {
          const iconCtx: FhemEvalContext =
            formattedValForIcon !== rawVal
              ? {
                  ...ctx,
                  VALUE: formattedValForIcon,
                  NUM: parseNumericReading(formattedValForIcon) ?? ctx.NUM,
                }
              : ctx;
          let iconRes = lookupAttrEvaluated(
            valueIconMap,
            iconCtx,
            rgDevice.name,
            true
          );
          if ((!iconRes.resolved || !iconRes.value) && iconCtx !== ctx) {
            iconRes = lookupAttrEvaluated(valueIconMap, ctx, rgDevice.name, true);
          }
          if (iconRes.resolved && iconRes.value) {
            const resolvedIcon =
              iconRes.value === '$VALUE' || iconRes.value === '%VALUE'
                ? formattedValForIcon || rawVal
                : iconRes.value;
            if (resolvedIcon === '%devStateIcon') {
              const resolved = resolveDevStateIcon(targetDev, allDevices);
              if (resolved) {
                icon = { name: resolved.name, color: resolved.color };
              }
            } else {
              icon = parseFhemIconSpec(resolvedIcon);
            }
          }
        }

        // 3. Evaluate `valueStyle` and `cellStyle` (plus automatic thermostat
        // deviation coloring fallback on `measured-temp` when no explicit valueStyle applies)
        const valueStyleRes = lookupAttrEvaluated(
          valueStyleMap,
          ctx,
          rgDevice.name,
          true
        );
        let valueStyle =
          valueStyleRes.resolved && valueStyleRes.value
            ? parseFhemStyleString(valueStyleRes.value)
            : undefined;
        if (
          !valueStyle?.color &&
          !timestampOnly &&
          found.key.toLowerCase() === 'measured-temp'
        ) {
          const desiredRaw =
            targetDev.readings['desired-temp']?.value ??
            targetDev.readings.desiredTemperature?.value;
          const devInfo = getThermostatDeviation(
            parseNumericReading(rawVal),
            parseNumericReading(desiredRaw)
          );
          if (devInfo.tone !== 'unknown') {
            const cssVar = `var(--thermo-${devInfo.tone.replace('_', '-')})`;
            valueStyle = { ...valueStyle, color: cssVar };
          }
        }
        const cellStyle = lookupCellStyle(cellStyleMap, colIndex, rowIndex1, ctx);
        const mergedStyle = mergeInlineStyles(cellStyle, valueStyle);

        // 4. Evaluate `commands` (buttons & dropdown selects)
        const cmdRes = lookupAttrEvaluated(commandsMap, ctx, rgDevice.name, true);
        const cmdParsed =
          cmdRes.resolved && cmdRes.value
            ? parseCommandOrWidget(cmdRes.value, targetDev, found.key, rawVal)
            : {};

        // 5. Evaluate `valueColumns` colspan
        const colSpanRaw = lookupAttrMapRaw(
          valueColumnsMap,
          targetDev.name,
          found.key,
          rawVal,
          rgDevice.name
        );
        const colSpan = parseColSpan(colSpanRaw);

        const { tone, isBadge } = timestampOnly
          ? { tone: 'muted' as ReadingsGroupCellTone, isBadge: false }
          : classifyCellTone(found.key, rawVal);

        cells.push({
          key: `${found.key}-${rIdx}`,
          readingName: found.key,
          rawValue: rawVal,
          displayValue: skipDueToUndef ? '' : displayVal,
          timestamp: found.time,
          tone,
          isBadge: icon ? false : isBadge,
          isEmpty: skipDueToUndef,
          colSpan: colSpan > 1 ? colSpan : undefined,
          icon,
          iconPrefix: icon && explicitPrefixText ? explicitPrefixText : undefined,
          iconSuffix: icon && explicitSuffixText ? explicitSuffixText : undefined,
          style: mergedStyle,
          command: cmdParsed.command,
          select: cmdParsed.select,
        });
      }

      if (isWildcard && matchedReadingCount === 0) {
        continue;
      }

      matchedDeviceNames.add(dev.name);
      visualRowIndex += 1;

      const labelInfo = formatDeviceRowLabel(dev, mappingMap, rgDevice.name);
      const rowCtx: FhemEvalContext = {
        DEVICE: dev.name,
        READING: '',
        VALUE: dev.readings.state?.value ?? dev.internalsState,
        NUM: parseNumericReading(dev.readings.state?.value) ?? 0,
        ALIAS: dev.alias,
        ROOM: dev.rooms[0] || '',
        STATE: dev.readings.state?.value ?? dev.internalsState,
        allDevices,
      };
      const nameStyleRes = lookupAttrEvaluated(
        nameStyleMap,
        rowCtx,
        rgDevice.name,
        false
      );
      const nameStyle = mergeInlineStyles(
        lookupCellStyle(cellStyleMap, 0, rowIndex1, rowCtx),
        nameStyleRes.resolved && nameStyleRes.value
          ? parseFhemStyleString(nameStyleRes.value)
          : undefined
      );
      const nameIconRes = lookupAttrEvaluated(
        nameIconMap,
        rowCtx,
        rgDevice.name,
        false
      );
      const nameIcon =
        nameIconRes.resolved && nameIconRes.value
          ? parseFhemIconSpec(nameIconRes.value)
          : undefined;

      rows.push({
        kind: 'device',
        id: `${dev.name}-${tIdx}`,
        deviceName: dev.name,
        label: labelInfo.label,
        indentLevel: labelInfo.indentLevel || undefined,
        isBold: labelInfo.isBold || nameStyle?.fontWeight === 'bold' || undefined,
        nameStyle,
        nameIcon,
        room: dev.rooms[0],
        existsInStore: true,
        cells,
      });
    }
  }

  // Fallback: if DEF produced no rows (e.g. missing DEF or unmatched devices),
  // render the readingsGroup's own readings cleanly so the card is never blank.
  let usedFallbackReadings = false;
  if (rows.length === 0) {
    const ownEntries = Object.entries(rgDevice.readings).filter(
      ([k, rd]) =>
        !(k === 'state' && rd.value.trim().toLowerCase() === 'initialized')
    );
    if (ownEntries.length > 0) {
      usedFallbackReadings = true;
      for (const [k, rd] of ownEntries) {
        const { tone, isBadge } = classifyCellTone(k, rd.value);
        rows.push({
          kind: 'device',
          id: `own-${k}`,
          label: prettifyReadingLabel(k),
          existsInStore: false,
          cells: [
            {
              key: k,
              readingName: k,
              rawValue: rd.value,
              displayValue: `${rd.value}${inferUnitSuffix(k, rd.value)}`,
              timestamp: rd.time,
              tone,
              isBadge,
            },
          ],
        });
      }
    }
  }

  const maxColumns = rows.reduce((acc, row) => {
    const span = row.cells.reduce((sum, c) => sum + (c.colSpan ?? 1), 0);
    return Math.max(acc, span);
  }, 0);

  // Align headers with device name column + value columns
  let headerCells: ReadingsGroupHeaderCell[] = [];
  if (!noHeading && maxColumns > 0) {
    if (explicitHeaderCells.length > 0) {
      const explicitSpan = explicitHeaderCells.reduce(
        (sum, h) => sum + h.colSpan,
        0
      );
      if (!noNames && explicitSpan === maxColumns) {
        headerCells = [{ label: 'Device', colSpan: 1 }, ...explicitHeaderCells];
      } else {
        headerCells = explicitHeaderCells;
      }
    } else if (usedFallbackReadings) {
      headerCells = [
        { label: 'Reading', colSpan: 1 },
        { label: 'Value', colSpan: 1 },
      ];
    } else if (
      inferredHeaders.length > 0 &&
      !hasHeterogeneousRows &&
      !(specLineCount > 1 && hasInlineStaticLabelColumn) &&
      !hasInlineStaticLabelColumn
    ) {
      const inferredCells = inferredHeaders.map((label) => ({
        label,
        colSpan: 1,
      }));
      headerCells = noNames
        ? inferredCells
        : [{ label: 'Device', colSpan: 1 }, ...inferredCells];
    }
  }

  const headers = headerCells.map((h) => h.label);

  return {
    headers,
    headerCells,
    showHeaders: !noHeading && headerCells.length > 0,
    showDeviceNames: !noNames,
    showTime,
    rows,
    matchedDeviceCount: matchedDeviceNames.size,
    maxColumns,
    rawDef,
    usedFallbackReadings,
  };
}

export interface ReadingsGroupMobileField {
  key: string;
  label: string;
  cell: ReadingsGroupCell;
}

/**
 * Resolve column header labels for each value column position (0-based into
 * `row.cells`), expanding header `colSpan` values and stripping the leading
 * device-name header column when `meta.showDeviceNames` is true.
 */
export function getReadingsGroupValueColumnLabels(
  meta: Pick<ReadingsGroupMeta, 'headerCells' | 'showDeviceNames'>
): string[] {
  const expanded: string[] = [];
  for (const hc of meta.headerCells) {
    const span = Math.max(1, hc.colSpan || 1);
    const label = hc.label.trim();
    for (let i = 0; i < span; i++) {
      expanded.push(label);
    }
  }
  return meta.showDeviceNames ? expanded.slice(1) : expanded;
}

/**
 * Extract non-empty cells from a `readingsGroup` device row paired with their
 * resolved column header label (falling back to prettified reading names when
 * headers are omitted or blank) for mobile stacked-card rendering.
 */
export function buildReadingsGroupMobileFields(
  row: ReadingsGroupRow,
  valueColumnLabels: readonly string[]
): ReadingsGroupMobileField[] {
  const fields: ReadingsGroupMobileField[] = [];
  let colOffset = 0;

  for (const cell of row.cells) {
    const span = Math.max(1, cell.colSpan || 1);
    const hasContent =
      !cell.isEmpty &&
      Boolean(
        cell.select ||
          cell.command ||
          cell.icon ||
          cell.displayValue.trim().length > 0
      );

    if (hasContent) {
      let label = valueColumnLabels[colOffset] || '';
      if (!label && !cell.isStatic && cell.readingName) {
        label = prettifyReadingLabel(cell.readingName);
      }
      fields.push({
        key: cell.key,
        label,
        cell,
      });
    }

    colOffset += span;
  }

  return fields;
}
