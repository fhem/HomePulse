import type { ParsedSetCommand } from '../../types/fhem';

/**
 * Parses an FHEM PossibleSets string into structured command definitions.
 *
 * Examples handled:
 * - "on:noArg off:noArg toggle"
 * - "pct:slider,0,1,100 dim:slider,0,5,100"
 * - "desired-temp:slider,5.0,0.5,30.0,1"
 * - "desired-temp:5.0,5.5,6.0,21.0,21.5,30.0" (Homematic numeric enum list)
 * - "brightness:colorpicker,BRI,0,1,254"
 * - "ct:colorpicker,CT,153,1,500"
 * - "rgb:colorpicker,RGB"
 * - "controlMode:auto,manual,boost"
 */
export function parsePossibleSets(raw?: string): Record<string, ParsedSetCommand> {
  const result: Record<string, ParsedSetCommand> = {};
  if (!raw || !raw.trim()) return result;

  const tokens = raw.trim().split(/\s+/);
  for (const token of tokens) {
    if (!token) continue;
    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) {
      result[token] = { name: token, type: 'flag' };
      continue;
    }

    const name = token.slice(0, colonIdx);
    const spec = token.slice(colonIdx + 1);
    if (!name) continue;

    result[name] = parseSetSpec(name, spec);
  }

  return result;
}

function parseSetSpec(name: string, spec: string): ParsedSetCommand {
  if (!spec || spec === 'noArg') {
    return { name, type: 'flag', rawSpec: spec };
  }

  if (spec === 'textField' || spec === 'textField-long' || spec === 'textFieldNL') {
    return { name, type: 'text', rawSpec: spec };
  }

  const parts = spec.split(',');
  const widgetKind = parts[0]?.toLowerCase();

  // slider,<min>,<step>,<max>[,floatPrecision]
  if (widgetKind === 'slider' && parts.length >= 4) {
    const min = Number(parts[1]);
    const step = Number(parts[2]);
    const max = Number(parts[3]);
    if (Number.isFinite(min) && Number.isFinite(step) && Number.isFinite(max)) {
      return {
        name,
        type: 'slider',
        min,
        step: step > 0 ? step : 1,
        max,
        rawSpec: spec,
      };
    }
  }

  // colorpicker,BRI,<min>,<step>,<max> or colorpicker,CT,<min>,<step>,<max>
  if (widgetKind === 'colorpicker') {
    const mode = parts[1]?.toUpperCase();
    if ((mode === 'BRI' || mode === 'CT' || mode === 'HUE') && parts.length >= 5) {
      const min = Number(parts[2]);
      const step = Number(parts[3]);
      const max = Number(parts[4]);
      if (Number.isFinite(min) && Number.isFinite(step) && Number.isFinite(max)) {
        return {
          name,
          type: 'slider',
          min,
          step: step > 0 ? step : 1,
          max,
          rawSpec: spec,
        };
      }
    }
    return { name, type: 'colorpicker', rawSpec: spec };
  }

  // Comma-separated options (enum or numeric range list like Homematic desired-temp)
  const options = parts.filter((item) => item.length > 0);
  if (options.length > 0) {
    const numericValues = options
      .map((item) => Number(item))
      .filter((num) => Number.isFinite(num));

    // If almost all options are numeric (e.g., desired-temp:on,off,5.0,5.5,...,30.0)
    if (numericValues.length >= 4 && numericValues.length >= options.length - 2) {
      const sorted = [...numericValues].sort((a, b) => a - b);
      const diffs: number[] = [];
      for (let i = 1; i < sorted.length; i++) {
        const diff = Number((sorted[i] - sorted[i - 1]).toFixed(2));
        if (diff > 0) diffs.push(diff);
      }
      const step = diffs.length > 0 ? Math.min(...diffs) : 0.5;
      return {
        name,
        type: 'slider',
        min: sorted[0],
        max: sorted[sorted.length - 1],
        step,
        options,
        rawSpec: spec,
      };
    }

    return {
      name,
      type: 'enum',
      options,
      rawSpec: spec,
    };
  }

  return { name, type: 'text', rawSpec: spec };
}
