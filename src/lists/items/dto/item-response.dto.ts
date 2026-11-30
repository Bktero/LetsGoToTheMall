import { Item } from '../entities/item.entity.js';

export class ItemResponseDto {
  /**
   * The ID of the item.
   * @example 51
   */
  itemId: number;

  /**
   * The description of the item: what to buy, with any useful details.
   * @example "Gorgonzola"
   */
  description: string;

  /**
   * When the item was created.
   */
  createdAt: Date;

  /**
   * When the item was picked up.
   *
   * If null, it means the item hasn't been picked up yet.
   */
  pickedUpAt: Date | null;

  /**
   * The position of the item in the list, according to the custom order set by the user.
   * @example 4
   */
  position: number;

  static fromEntity(item: Item): ItemResponseDto {
    return {
      itemId: item.itemId,
      description: item.description,
      createdAt: item.createdAt,
      pickedUpAt: item.pickedUpAt,
      position: item.position,
    };
  }
}
