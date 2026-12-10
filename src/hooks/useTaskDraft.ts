import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '@/db/dexie';
import { updateTask, type UpdateTaskPatch } from '@/db/repositories/taskRepo';
import type { Task } from '@/types/models';

type Draft = { title: string; notes: string; targetMinutes: string };
type Field = keyof Draft;

function fromTask(task: Task | null | undefined): Draft {
  return {
    title: task?.title ?? '',
    notes: task?.notes ?? '',
    targetMinutes: task?.target_duration_sec == null ? '' : String(task.target_duration_sec / 60),
  };
}

export function useTaskDraft(task: Task | null | undefined) {
  const [draft, setDraft] = useState<Draft>(() => fromTask(task));
  const [error, setError] = useState<string | null>(null);
  const values = useRef(draft);
  const dirty = useRef(new Set<Field>());
  const invalidTarget = useRef(false);
  const latestTask = useRef(task);
  latestTask.current = task;
  const pending = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!task) return;
    const incoming = fromTask(task);
    const next = { ...values.current };
    for (const field of Object.keys(incoming) as Field[]) {
      if (!dirty.current.has(field)) next[field] = incoming[field];
    }
    values.current = next;
    setDraft(next);
  }, [task]);

  const change = useCallback((field: Field, value: string, badInput = false) => {
    dirty.current.add(field);
    if (field === 'targetMinutes') invalidTarget.current = badInput;
    values.current = { ...values.current, [field]: value };
    setDraft(values.current);
    setError(null);
  }, []);

  const save = useCallback((): Promise<boolean> => {
    const commit = async () => {
      const current = latestTask.current;
      if (!current) return false;
      const snapshot = { ...values.current };
      const invalidTargetSnapshot = invalidTarget.current;
      const fields = [...dirty.current];
      const patch: UpdateTaskPatch = {};
      try {
        for (const field of fields) {
          if (field === 'title') {
            const title = snapshot.title.trim();
            if (!title) throw new Error('Tên việc không được để trống.');
            if (title !== current.title) patch.title = title;
          } else if (field === 'notes') {
            const notes = snapshot.notes.trim() || null;
            if (notes !== current.notes) patch.notes = notes;
          } else {
            const minutes = Number(snapshot.targetMinutes);
            const seconds = Math.round(minutes * 60);
            if (invalidTargetSnapshot || !Number.isFinite(minutes) || minutes < 0 || seconds > 2147483647 || (minutes > 0 && seconds < 1)) {
              throw new Error('Mục tiêu phải là số phút hợp lệ, không âm.');
            }
            const target = !snapshot.targetMinutes.trim() || minutes === 0 ? null : seconds;
            if (target !== current.target_duration_sec) patch.target_duration_sec = target;
          }
        }
        const saved = Object.keys(patch).length ? await updateTask(current.id, patch, db) : current;
        if (!saved) throw new Error('Việc đã bị xóa. Không thể lưu thay đổi.');
        for (const field of fields) {
          if (values.current[field] === snapshot[field] && (field !== 'targetMinutes' || invalidTarget.current === invalidTargetSnapshot)) dirty.current.delete(field);
        }
        if (mounted.current) setError(null);
        return true;
      } catch (cause) {
        if (mounted.current) setError(cause instanceof Error ? cause.message : 'Chưa lưu được thay đổi. Vui lòng thử lại.');
        return false;
      }
    };
    // Blur and close can arrive together; serialize them so the second sees committed fields.
    const result = (pending.current ?? Promise.resolve(true)).then(commit);
    pending.current = result;
    void result.finally(() => { if (pending.current === result) pending.current = null; });
    return result;
  }, []);

  return { draft, change, save, error };
}
