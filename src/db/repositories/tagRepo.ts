import type { Tag } from '../../types/models';
import { type CadenceDB, db } from '../dexie';
import { enqueueOutbox } from './outbox';
import { assertTag } from '../../engines/backupValidation';

export interface CreateTagInput {
  id?: string;
  name: string;
  color: string;
  is_default?: boolean;
}

export type UpdateTagPatch = Partial<Pick<Tag, 'name' | 'color'>>;

export async function listTags(
  userId: string,
  database: CadenceDB = db,
): Promise<Tag[]> {
  const rows = await database.tags.where('user_id').equals(userId).toArray();
  return rows.filter((t) => t.deleted_at === null);
}

export async function createTag(
  userId: string,
  input: CreateTagInput,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Tag> {
  const tag: Tag = {
    id: input.id ?? crypto.randomUUID(),
    user_id: userId,
    name: input.name.trim(),
    color: input.color,
    is_default: input.is_default ?? false,
    updated_at: nowIso,
    deleted_at: null,
  };
  assertTag(tag);

  await database.transaction(
    'rw',
    [database.tags, database.sync_outbox],
    async () => {
      await database.tags.add(tag);
      await enqueueOutbox(database, {
        userId,
        tableName: 'tags',
        recordId: tag.id,
        operation: 'upsert',
        updatedAt: nowIso,
      });
    },
  );

  return tag;
}

export async function updateTag(
  tagId: string,
  patch: UpdateTagPatch,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<Tag | null> {
  return database.transaction(
    'rw',
    [database.tags, database.sync_outbox],
    async () => {
      const existing = await database.tags.get(tagId);
      if (!existing || existing.deleted_at !== null) {
        return null;
      }

      const updated: Tag = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        updated_at: nowIso,
      };
      assertTag(updated);

      await database.tags.put(updated);
      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tags',
        recordId: tagId,
        operation: 'upsert',
        updatedAt: nowIso,
      });

      return updated;
    },
  );
}

export async function softDeleteTag(
  tagId: string,
  database: CadenceDB = db,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  return database.transaction(
    'rw',
    [database.tags, database.sync_outbox],
    async () => {
      const existing = await database.tags.get(tagId);
      if (!existing || existing.deleted_at !== null) {
        return false;
      }

      await database.tags.update(tagId, {
        deleted_at: nowIso,
        updated_at: nowIso,
      });

      await enqueueOutbox(database, {
        userId: existing.user_id,
        tableName: 'tags',
        recordId: tagId,
        operation: 'delete',
        updatedAt: nowIso,
      });

      return true;
    },
  );
}
