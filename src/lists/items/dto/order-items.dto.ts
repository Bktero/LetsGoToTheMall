import { ArrayUnique, IsArray, IsInt } from 'class-validator';

export class OrderItemsDto {
  /**
   * The IDs of the items in the desired order.
   * @example [15, 1, 98, 25, 26]
   */
  @IsArray()
  @IsInt({ each: true })
  @ArrayUnique()
  // We cannot add @ArrayMaxSize because there is no length limit to a list
  itemIds: number[];
}
