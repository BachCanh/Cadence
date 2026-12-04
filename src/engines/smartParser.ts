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
  working = working.replace(priorityRe, (match, level: string) => {
    const lower = level.toLowerCase();
    if (lower === 'high' || lower === 'cao') {
      priority = 'high';
    } else if (lower === 'medium' || lower === 'trung') {
      priority = 'medium';
    } else if (lower === 'low' || lower === 'thấp') {
      priority = 'low';
    }
    tokens.push({ type: 'priority', raw: match, value: priority });
    return ' ';
  });

  // 2. Extract #tags
  const tagRe = /(?<![\p{L}\p{N}_])#([\p{L}\p{N}_-]+)/gu;
  working = working.replace(tagRe, (match, tagName: string) => {
    const lower = tagName.toLowerCase();
    if (!matchedTagNames.some((n) => n.toLowerCase() === lower)) {
      const existing = tagLookup.get(lower);
      matchedTagNames.push(existing ? existing.name : tagName);
      if (existing && !tagIds.includes(existing.id)) {
        tagIds.push(existing.id);
      }
      tokens.push({
        type: 'tag',
        raw: match,
        value: existing ? existing.name : tagName,
      });
    }
    return ' ';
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
        });
        working =
          working.slice(0, match.index) +
          ' ' +
          working.slice(match.index + match[0].length);
        break;
      }
    }
  }

  // 4. Extract duration (compound first, then single unit)
  const compoundDurationRe =
    /(?<![\p{L}\p{N}_])(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|hr|h|giờ|tiếng|g)\s*(\d+(?:[.,]\d+)?)\s*(?:minutes?|mins?|min|m|phút|ph|p)(?![\p{L}\p{N}_])/iu;

  const compoundMatch = compoundDurationRe.exec(working);
  if (compoundMatch) {
    const hours = Number(compoundMatch[1].replace(',', '.'));
    const minutes = Number(compoundMatch[2].replace(',', '.'));
    const totalSec = Math.round(hours * 3600 + minutes * 60);
    if (totalSec > 0) {
      targetDurationSec = totalSec;
      tokens.push({
        type: 'duration',
        raw: compoundMatch[0],
        value: totalSec,
      });
      working =
        working.slice(0, compoundMatch.index) +
        ' ' +
        working.slice(compoundMatch.index + compoundMatch[0].length);
    }
  } else {
    const singleDurationRe =
      /(?<![\p{L}\p{N}_])(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|hr|h|giờ|tiếng|g|minutes?|mins?|min|m|phút|ph|p)(?![\p{L}\p{N}_])/iu;
    const singleMatch = singleDurationRe.exec(working);
    if (singleMatch) {
      const amount = Number(singleMatch[1].replace(',', '.'));
      const unit = singleMatch[2].toLowerCase();
      const totalSec = HOUR_UNITS.has(unit)
        ? Math.round(amount * 3600)
        : Math.round(amount * 60);
      if (totalSec > 0) {
        targetDurationSec = totalSec;
        tokens.push({
          type: 'duration',
          raw: singleMatch[0],
          value: totalSec,
        });
        working =
          working.slice(0, singleMatch.index) +
          ' ' +
          working.slice(singleMatch.index + singleMatch[0].length);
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
