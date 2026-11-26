import { IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateItemDto {
  /**
   * The description of the item: what to buy, with any useful details.
   *
   * Leading and trailing whitespaces are trimmed.
   * @example "Gorgonzola"
   */
  @IsString()
  @MinLength(1)
  @MaxLength(1500)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  description: string;
}
