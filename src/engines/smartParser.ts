import type { Priority, Tag } from '../types/models';

export type ParsedTokenType =
  | 'duration'
  | 'time'
  | 'deadline'
  | 'priority'
  | 'tag';

export interface ParsedToken {
  type: ParsedTokenType;
  raw: string;
  value: string | number;
  start: number;
  end: number;
}

export interface ParsedTaskInput {
  title: string;
  target_duration_sec: number | null;
  scheduled_time: string | null;
  is_deadline: boolean;
  priority: Priority;
  matched_tag_names: string[];
  tag_ids: string[];
  tokens: ParsedToken[];
}

const DEADLINE_KEYWORDS = new Set([
  'trước',
  'hạn',
  'deadline',
  'by',
  'before',
]);

const HOUR_UNITS = new Set(['h', 'hr', 'hrs', 'hour', 'hours', 'g', 'giờ', 'tiếng']);

const WORD_NUMBER_MAP: Record<string, number> = {
  'forty-five': 45,
  'forty five': 45,
  thirty: 30,
  twenty: 20,
  fifteen: 15,
  ten: 10,
  five: 5,
  three: 3,
  two: 2,
  one: 1,
  an: 1,
  a: 1,
  'bốn mươi lăm': 45,
  'bốn lăm': 45,
  'ba mươi': 30,
  'hai mươi': 20,
  'mười lăm': 15,
  mười: 10,
  năm: 5,
  ba: 3,
  hai: 2,
  một: 1,
};

const WORD_NUMBER_PATTERN =
  'forty[-\\s]five|thirty|twenty|fifteen|ten|five|three|two|one|an|a|bốn\\s+mươi\\s+lăm|bốn\\s+lăm|ba\\s+mươi|hai\\s+mươi|mười\\s+lăm|mười|năm|ba|hai|một';

function parseWordNumber(raw: string): number | null {
  const normalized = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (normalized in WORD_NUMBER_MAP) {
    return WORD_NUMBER_MAP[normalized];
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

const LEADING_CONNECTOR_RE =
  /^(?:on|for|at|by|before|lúc|vào|trước|hạn)(?=$|\s)/iu;
const TRAILING_CONNECTOR_RE =
  /(?:^|\s)(?:on|for|at|by|before|lúc|vào|trước|hạn)$/iu;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeTime(
  rawHour: number,
  rawMinute: number,
  meridiem?: string,
): string | null {
  let hour = rawHour;
  if (meridiem) {
    const m = meridiem.toLowerCase();
    if (hour < 1 || hour > 12) return null;
    if (m === 'am') {
      hour = hour === 12 ? 0 : hour;
    } else if (m === 'pm') {
      hour = hour === 12 ? 12 : hour + 12;
    }
  }
  if (hour < 0 || hour > 23 || rawMinute < 0 || rawMinute > 59) {
    return null;
  }
  return `${pad2(hour)}:${pad2(rawMinute)}`;
}

function collapseSpaces(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function stripEdgeConnectors(input: string): string {
  let current = collapseSpaces(input);
  let prev: string;
  do {
    prev = current;
    current = current.replace(LEADING_CONNECTOR_RE, '').trim();
    current = current.replace(TRAILING_CONNECTOR_RE, '').trim();
  } while (current !== prev);
  return collapseSpaces(current);
}

/**
 * Parses a Vietnamese/English quick-add task string into structured fields
 * and extracted Preview Chip tokens.
 */
export function parseTaskInput(
  raw: string,
  existingTags: ReadonlyArray<Pick<Tag, 'id' | 'name'>> = [],
): ParsedTaskInput {
  let working = raw;
  const tokens: ParsedToken[] = [];

  let targetDurationSec: number | null = null;
  let scheduledTime: string | null = null;
  let isDeadline = false;
  let priority: Priority = 'none';
  const matchedTagNames: string[] = [];
  const tagIds: string[] = [];

  const tagLookup = new Map<string, Pick<Tag, 'id' | 'name'>>();
  for (const tag of existingTags) {
    tagLookup.set(tag.name.toLowerCase(), tag);
  }

  // 1. Extract priority (!high / !cao, !medium / !trung, !low / !thấp)
  const priorityRe =
    /(?<![\p{L}\p{N}_])!(high|cao|medium|trung|low|thấp)(?![\p{L}\p{N}_])/giu;
  working = working.replace(priorityRe, (match, level: string, offset: number) => {
    const lower = level.toLowerCase();
    if (lower === 'high' || lower === 'cao') {
      priority = 'high';
    } else if (lower === 'medium' || lower === 'trung') {
      priority = 'medium';
    } else if (lower === 'low' || lower === 'thấp') {
      priority = 'low';
    }
    tokens.push({ type: 'priority', raw: match, value: priority, start: offset, end: offset + match.length });
    return ' '.repeat(match.length);
  });

  // 2. Extract #tags
  const tagRe = /(?<![\p{L}\p{N}_])#([\p{L}\p{N}_-]+)/gu;
  working = working.replace(tagRe, (match, tagName: string, offset: number) => {
    const lower = tagName.toLowerCase();
    if (!matchedTagNames.some((n) => n.toLowerCase() === lower)) {
      const existing = tagLookup.get(lower);
      matchedTagNames.push(existing ? existing.name : tagName);
      if (existing && !tagIds.includes(existing.id)) {
        tagIds.push(existing.id);
      }
    }
    tokens.push({ type: 'tag', raw: match, value: tagName, start: offset, end: offset + match.length });
    return ' '.repeat(match.length);
  });

  // 3. Extract scheduled time & deadline (before duration so "lúc 20h" or "20h30" isn't confused with duration)
  const timePatterns: Array<{
    regex: RegExp;
    parse: (m: RegExpExecArray) => { time: string; deadline: boolean } | null;
  }> = [
    // HH:mm [am|pm] with optional keyword
    {
      regex:
        /(?<![\p{L}\p{N}_])(?:(trước|hạn|deadline|by|before|lúc|vào|at)\s+)?(\d{1,2}):(\d{2})(?:\s*(am|pm))?(?![\p{L}\p{N}_])/iu,
      parse: (m) => {
        const kw = m[1]?.toLowerCase();
        const time = normalizeTime(Number(m[2]), Number(m[3]), m[4]);
        if (!time) return null;
        return { time, deadline: kw ? DEADLINE_KEYWORDS.has(kw) : false };
      },
    },
    // H am|pm with optional keyword
    {
      regex:
        /(?<![\p{L}\p{N}_])(?:(trước|hạn|deadline|by|before|lúc|vào|at)\s+)?(\d{1,2})\s*(am|pm)(?![\p{L}\p{N}_])/iu,
      parse: (m) => {
        const kw = m[1]?.toLowerCase();
        const time = normalizeTime(Number(m[2]), 0, m[3]);
        if (!time) return null;
        return { time, deadline: kw ? DEADLINE_KEYWORDS.has(kw) : false };
      },
    },
    // HHhMM (e.g. 20h30, 8h15) — must NOT be followed by minute unit like m/min/p/phút
    {
      regex:
        /(?<![\p{L}\p{N}_])(?:(trước|hạn|deadline|by|before|lúc|vào|at)\s+)?(\d{1,2})h(\d{2})(?![\p{L}\p{N}_])/iu,
      parse: (m) => {
        const kw = m[1]?.toLowerCase();
        const time = normalizeTime(Number(m[2]), Number(m[3]));
        if (!time) return null;
        return { time, deadline: kw ? DEADLINE_KEYWORDS.has(kw) : false };
      },
    },
    // Keyword + HHh (e.g. "lúc 20h", "trước 8h")
    {
      regex:
        /(?<![\p{L}\p{N}_])(trước|hạn|deadline|by|before|lúc|vào|at)\s+(\d{1,2})h(?![\p{L}\p{N}_])/iu,
      parse: (m) => {
        const kw = m[1].toLowerCase();
        const time = normalizeTime(Number(m[2]), 0);
        if (!time) return null;
        return { time, deadline: DEADLINE_KEYWORDS.has(kw) };
      },
    },
    // Bare 13h..23h (unambiguous 24h clock time like "20h")
    {
      regex: /(?<![\p{L}\p{N}_])(1[3-9]|2[0-3])h(?![\p{L}\p{N}_])/iu,
      parse: (m) => {
        const time = normalizeTime(Number(m[1]), 0);
        if (!time) return null;
        return { time, deadline: false };
      },
    },
  ];

  for (const { regex, parse } of timePatterns) {
    const match = regex.exec(working);
    if (match) {
      const parsed = parse(match);
      if (parsed) {
        scheduledTime = parsed.time;
        isDeadline = parsed.deadline;
        tokens.push({
          type: parsed.deadline ? 'deadline' : 'time',
          raw: match[0],
          value: parsed.time,
          start: match.index, end: match.index + match[0].length,
        });
        working =
          working.slice(0, match.index) +
          ' '.repeat(match[0].length) +
          working.slice(match.index + match[0].length);
        break;
      }
    }
  }

  // 4. Extract duration (numeric compound -> idiomatic fractions -> numeric single -> word-number compound -> word-number single)
  const applyDurationMatch = (match: RegExpExecArray, totalSec: number) => {
    if (totalSec <= 0) return;
    targetDurationSec = totalSec;
    tokens.push({
      type: 'duration',
      raw: match[0],
      value: totalSec,
      start: match.index, end: match.index + match[0].length,
    });
    working =
      working.slice(0, match.index) +
      ' '.repeat(match[0].length) +
      working.slice(match.index + match[0].length);
  };

  const compoundDurationRe =
    /(?<![\p{L}\p{N}_])(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|hr|h|giờ|tiếng|g)\s*(\d+(?:[.,]\d+)?)\s*(?:minutes?|mins?|min|m|phút|ph|p)(?![\p{L}\p{N}_])/iu;
  const singleDurationRe =
    /(?<![\p{L}\p{N}_])(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|hr|h|giờ|tiếng|g|minutes?|mins?|min|m|phút|ph|p)(?![\p{L}\p{N}_])/iu;
  const wordCompoundDurationRe = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${WORD_NUMBER_PATTERN})\\s*(?:hours?|hrs?|hr|giờ|tiếng)\\s*(${WORD_NUMBER_PATTERN})\\s*(?:minutes?|mins?|min|phút)(?![\\p{L}\\p{N}_])`,
    'iu',
  );
  const wordSingleDurationRe = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${WORD_NUMBER_PATTERN})\\s*(hours?|hrs?|hr|giờ|tiếng|minutes?|mins?|min|phút)(?![\\p{L}\\p{N}_])`,
    'iu',
  );

  const halfAnHourRe = /(?<![\p{L}\p{N}_])half\s+an\s+hour(?![\p{L}\p{N}_])/iu;
  const hourAndAHalfRe =
    /(?<![\p{L}\p{N}_])(?:an|one)\s+hour\s+and\s+a\s+half(?![\p{L}\p{N}_])/iu;
  const nuaTiengRe =
    /(?<![\p{L}\p{N}_])nửa\s+(?:tiếng|giờ)(?![\p{L}\p{N}_])/iu;
  const tiengRuoiRe =
    /(?<![\p{L}\p{N}_])(một|hai|ba|\d+)\s+(?:tiếng|giờ)\s+rưỡi(?![\p{L}\p{N}_])/iu;

  const compoundMatch = compoundDurationRe.exec(working);
  if (compoundMatch) {
    const hours = Number(compoundMatch[1].replace(',', '.'));
    const minutes = Number(compoundMatch[2].replace(',', '.'));
    applyDurationMatch(compoundMatch, Math.round(hours * 3600 + minutes * 60));
  } else {
    let matchedIdiom = false;

    const hourAndAHalfMatch = hourAndAHalfRe.exec(working);
    if (hourAndAHalfMatch) {
      applyDurationMatch(hourAndAHalfMatch, 5400);
      matchedIdiom = true;
    } else {
      const halfAnHourMatch = halfAnHourRe.exec(working);
      if (halfAnHourMatch) {
        applyDurationMatch(halfAnHourMatch, 1800);
        matchedIdiom = true;
      } else {
        const tiengRuoiMatch = tiengRuoiRe.exec(working);
        if (tiengRuoiMatch) {
          const baseHours = parseWordNumber(tiengRuoiMatch[1]);
          if (baseHours !== null && baseHours > 0) {
            applyDurationMatch(tiengRuoiMatch, Math.round((baseHours + 0.5) * 3600));
            matchedIdiom = true;
          }
        } else {
          const nuaTiengMatch = nuaTiengRe.exec(working);
          if (nuaTiengMatch) {
            applyDurationMatch(nuaTiengMatch, 1800);
            matchedIdiom = true;
          }
        }
      }
    }

    if (!matchedIdiom) {
      const singleMatch = singleDurationRe.exec(working);
      if (singleMatch) {
        const amount = Number(singleMatch[1].replace(',', '.'));
        const unit = singleMatch[2].toLowerCase();
        const totalSec = HOUR_UNITS.has(unit)
          ? Math.round(amount * 3600)
          : Math.round(amount * 60);
        applyDurationMatch(singleMatch, totalSec);
      } else {
        const wordCompoundMatch = wordCompoundDurationRe.exec(working);
        if (wordCompoundMatch) {
          const hours = parseWordNumber(wordCompoundMatch[1]);
          const minutes = parseWordNumber(wordCompoundMatch[2]);
          if (hours !== null && minutes !== null) {
            applyDurationMatch(
              wordCompoundMatch,
              Math.round(hours * 3600 + minutes * 60),
            );
          }
        } else {
          const wordSingleMatch = wordSingleDurationRe.exec(working);
          if (wordSingleMatch) {
            const amount = parseWordNumber(wordSingleMatch[1]);
            const unit = wordSingleMatch[2].toLowerCase();
            if (amount !== null) {
              const totalSec = HOUR_UNITS.has(unit)
                ? Math.round(amount * 3600)
                : Math.round(amount * 60);
              applyDurationMatch(wordSingleMatch, totalSec);
            }
          }
        }
      }
    }
  }

  // 5. Clean up title (Patch v1.1: strip dangling edge prepositions when tokens were extracted)
  const cleanedTitle =
    tokens.length > 0 ? stripEdgeConnectors(working) : collapseSpaces(working);

  return {
    title: cleanedTitle,
    target_duration_sec: targetDurationSec,
    scheduled_time: scheduledTime,
    is_deadline: isDeadline,
    priority,
    matched_tag_names: matchedTagNames,
    tag_ids: tagIds,
    tokens,
  };
}

/** Remove every matching token from the displayed source, then parse afresh. */
export function removePreviewToken(input: string, type: ParsedTokenType, tagName?: string): string {
  let current = input;
  while (true) {
    const tokens = parseTaskInput(current).tokens.filter(token =>
      (type === 'time' || type === 'deadline' ? token.type === 'time' || token.type === 'deadline' : token.type === type) &&
      (type !== 'tag' || String(token.value).toLowerCase() === tagName?.toLowerCase()));
    if (!tokens.length) break;
    for (const token of tokens.sort((a, b) => b.start - a.start)) current = current.slice(0, token.start) + ' ' + current.slice(token.end);
  }
  return stripEdgeConnectors(current);
}
