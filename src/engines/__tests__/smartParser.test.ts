import { describe, expect, it } from 'vitest';
import { parseTaskInput } from '../smartParser';

describe('smartParser (VI & EN + Patch v1.1 connector cleanup)', () => {
  it('does not misparse bare numbers in "complete for phase 1 dalat-planer"', () => {
    const res = parseTaskInput('complete for phase 1 dalat-planer');
    expect(res.title).toBe('complete for phase 1 dalat-planer');
    expect(res.target_duration_sec).toBeNull();
    expect(res.scheduled_time).toBeNull();
    expect(res.is_deadline).toBe(false);
    expect(res.priority).toBe('none');
    expect(res.tokens).toHaveLength(0);
  });

  it('parses deadline in "finish security audit phase for vkd trước 22:00"', () => {
    const res = parseTaskInput('finish security audit phase for vkd trước 22:00');
    expect(res.title).toBe('finish security audit phase for vkd');
    expect(res.target_duration_sec).toBeNull();
    expect(res.scheduled_time).toBe('22:00');
    expect(res.is_deadline).toBe(true);
  });

  it('strips dangling "on" connector in "30 minutes on leetcode"', () => {
    const res = parseTaskInput('30 minutes on leetcode');
    expect(res.title).toBe('leetcode');
    expect(res.target_duration_sec).toBe(1800);
    expect(res.scheduled_time).toBeNull();
    expect(res.is_deadline).toBe(false);
  });

  it('parses duration and scheduled time in "1 hour on English lúc 20h"', () => {
    const res = parseTaskInput('1 hour on English lúc 20h');
    expect(res.title).toBe('English');
    expect(res.target_duration_sec).toBe(3600);
    expect(res.scheduled_time).toBe('20:00');
    expect(res.is_deadline).toBe(false);
  });

  it('parses duration and deadline in "1 hour on English trước 20:00"', () => {
    const res = parseTaskInput('1 hour on English trước 20:00');
    expect(res.title).toBe('English');
    expect(res.target_duration_sec).toBe(3600);
    expect(res.scheduled_time).toBe('20:00');
    expect(res.is_deadline).toBe(true);
  });

  it('parses Vietnamese duration in "30 phút workout"', () => {
    const res = parseTaskInput('30 phút workout');
    expect(res.title).toBe('workout');
    expect(res.target_duration_sec).toBe(1800);
    expect(res.scheduled_time).toBeNull();
    expect(res.is_deadline).toBe(false);
  });

  it('supports compound durations, 12h/24h formats, #tags, priority, and preview tokens', () => {
    const existingTags = [
      { id: 'tag-study', name: 'Study' },
      { id: 'tag-work', name: 'Work' },
    ];

    const res = parseTaskInput(
      '1h30m ôn thi IELTS by 8:30pm #study !high',
      existingTags,
    );

    expect(res.title).toBe('ôn thi IELTS');
    expect(res.target_duration_sec).toBe(5400);
    expect(res.scheduled_time).toBe('20:30');
    expect(res.is_deadline).toBe(true);
    expect(res.priority).toBe('high');
    expect(res.matched_tag_names).toEqual(['Study']);
    expect(res.tag_ids).toEqual(['tag-study']);
    expect(res.tokens.map((t) => t.type)).toEqual([
      'priority',
      'tag',
      'deadline',
      'duration',
    ]);
  });

  it('supports Vietnamese compound duration and priority keywords', () => {
    const res = parseTaskInput('1 tiếng 30 phút đọc sách !cao lúc 20h30');
    expect(res.title).toBe('đọc sách');
    expect(res.target_duration_sec).toBe(5400);
    expect(res.scheduled_time).toBe('20:30');
    expect(res.is_deadline).toBe(false);
    expect(res.priority).toBe('high');
  });
});
