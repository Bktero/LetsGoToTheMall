import {
  ItemChanges,
  ItemsRepository,
} from '../../lists/items/items.repository.js';
import { Item } from '../../lists/items/entities/item.entity.js';
import {
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DATABASE, type MyDatabase, type MyTransaction } from './database.js';
import { items } from './schema.js';
import { and, eq, max, sql } from 'drizzle-orm';
import { hasChanges } from './has-changes.js';

/**
 * Columns that an update can change, derived from the schema so that the types
 * stay in sync. A key that is not listed here fails the build.
 */
type DatabaseItemChanges = Partial<
  Pick<typeof items.$inferInsert, 'description' | 'pickedUpAt'>
>;

@Injectable()
export class SqliteItemsRepository implements ItemsRepository {
  constructor(@Inject(DATABASE) private readonly database: MyDatabase) {}

  async create(listId: number, description: string): Promise<Item | null> {
    if (!this.listExists(this.database, listId)) {
      return null;
    }

    // Not awaited: it runs as a subquery of the insert, in the same statement
    // coalesce() is required because max() returns NULL where there is no element in the list
    // max() is used because deleting an item leaves a gap in the list of positions
    const nextPosition = this.database
      .select({ next_position: sql`coalesce(${max(items.position)}, -1) + 1` })
      .from(items)
      .where(eq(items.listId, listId));

    const [row] = await this.database
      .insert(items)
      .values({ listId, description, position: sql`(${nextPosition})` })
      .returning();
    return row;
  }

  async findAll(listId: number): Promise<Item[] | null> {
    if (!this.listExists(this.database, listId)) {
      return null;
    }

    return this.getItems(this.database, listId);
  }

  async findById(listId: number, itemId: number): Promise<Item | null> {
    const row = await this.database.query.items.findFirst({
      where: (items, { eq, and }) =>
        and(eq(items.listId, listId), eq(items.itemId, itemId)),
    });

    return row ?? null;
  }

  async remove(listId: number, itemId: number): Promise<Item | null> {
    const [row] = await this.database
      .delete(items)
      .where(and(eq(items.listId, listId), eq(items.itemId, itemId)))
      .returning();

    return row ?? null;
  }

  async update(
    listId: number,
    itemId: number,
    changes: ItemChanges,
  ): Promise<Item | null> {
    const item = await this.findById(listId, itemId);
    if (item === null) {
      return null;
    }

    if (!hasChanges(changes)) {
      return item;
    }

    const dbChanges: DatabaseItemChanges = {
      description: changes.description,
      pickedUpAt: newPickedUpAt(item.pickedUpAt, changes.pickedUp),
    };

    const [updatedRow] = await this.database
      .update(items)
      .set(dbChanges)
      .where(and(eq(items.listId, listId), eq(items.itemId, itemId)))
      .returning();

    return updatedRow ?? null;
  }

  async order(listId: number, itemIds: number[]): Promise<Item[] | null> {
    const output = this.database.transaction((transaction) => {
      if (!this.listExists(transaction, listId)) {
        return null;
      }

      // Get its items
      // The variable name has an underscore to avoid shadowing in the update() below, as it's the name of the table too
      const items_ = this.getItems(transaction, listId);

      // Check that the input array contains all the item ids, nothing more.
      // It holds no duplicates: the DTO rejects them.
      const itemIdsSet = new Set(itemIds);
      const existingItemIds = items_.map((item) => item.itemId);

      if (existingItemIds.length !== itemIdsSet.size) {
        throw new UnprocessableEntityException(
          `Too many or too few ids: got ${itemIds.length}, expected ${existingItemIds.length} ids`,
        );
        // FIXME retourner une erreur avec une union et une enum, pour ne pas avoir d'erreur http ici
      }

      if (!existingItemIds.every((id) => itemIdsSet.has(id))) {
        throw new UnprocessableEntityException(
          `Some ids are missing: got ${JSON.stringify(itemIds)}, expected ${JSON.stringify(existingItemIds)}`,
        );
      }

      // Update items to save the new order
      itemIds.forEach((itemId, position) => {
        transaction
          .update(items)
          .set({ position })
          .where(and(eq(items.listId, listId), eq(items.itemId, itemId)))
          .run();
      });

      // Find again to be sure to return the order of the database
      return this.getItems(transaction, listId);
    });

    return output;
  }

  private listExists(db: MyDatabase | MyTransaction, listId: number): boolean {
    const row = db.query.lists
      .findFirst({ where: (lists, { eq }) => eq(lists.listId, listId) })
      .sync();
    return row !== undefined;
  }

  private getItems(db: MyDatabase | MyTransaction, listId: number): Item[] {
    return db.query.items
      .findMany({
        where: (items, { eq }) => eq(items.listId, listId),
        // The item ID breaks ties, so that the order is always the same
        orderBy: (items, { asc }) => [asc(items.position), asc(items.itemId)],
      })
      .sync();
  }
}

/**
 * Computes the new pickedUpAt value from the current one and the requested change.
 * Returns undefined when there is no change, so that the column is left untouched.
 */
function newPickedUpAt(
  current: Date | null,
  pickedUp: boolean | undefined,
): Date | null | undefined {
  if (pickedUp === undefined) {
    return undefined;
  }
  // Keep the original timestamp if the item was already picked up
  return pickedUp ? (current ?? new Date()) : null;
}
