import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ItemsService } from './items.service.js';
import { CreateItemDto } from './dto/create-item.dto.js';
import { UpdateItemDto } from './dto/update-item.dto.js';
import { ItemResponseDto } from './dto/item-response.dto.js';
import { ApiOperation } from '@nestjs/swagger';
import { OrderItemsDto } from './dto/order-items.dto.js';

@Controller('lists/:listId/items')
export class ItemsController {
  constructor(private readonly itemsService: ItemsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new item in the give list.' })
  async create(
    @Param('listId', ParseIntPipe) listId: number,
    @Body() createItemDto: CreateItemDto,
  ): Promise<ItemResponseDto> {
    const item = await this.itemsService.create(listId, createItemDto);
    return ItemResponseDto.fromEntity(item);
  }

  @Get()
  @ApiOperation({ summary: 'Get all items in a list.' })
  async findAll(
    @Param('listId', ParseIntPipe) listId: number,
  ): Promise<ItemResponseDto[]> {
    const items = await this.itemsService.findAll(listId);
    return items.map((item) => ItemResponseDto.fromEntity(item));
  }

  @Get(':itemId')
  @ApiOperation({ summary: 'Get an item by ID in a list.' })
  async findOne(
    @Param('listId', ParseIntPipe) listId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
  ): Promise<ItemResponseDto> {
    const item = await this.itemsService.findOne(listId, itemId);
    return ItemResponseDto.fromEntity(item);
  }

  @Patch(':itemId')
  @ApiOperation({ summary: 'Edit an item by ID in a list.' })
  async update(
    @Param('listId', ParseIntPipe) listId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() updateItemDto: UpdateItemDto,
  ): Promise<ItemResponseDto> {
    const item = await this.itemsService.update(listId, itemId, updateItemDto);
    return ItemResponseDto.fromEntity(item);
  }

  @Delete(':itemId')
  @ApiOperation({ summary: 'Remove an item by ID in a list.' })
  async remove(
    @Param('listId', ParseIntPipe) listId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
  ): Promise<ItemResponseDto> {
    const item = await this.itemsService.remove(listId, itemId);
    return ItemResponseDto.fromEntity(item);
  }

  @Put('order')
  @ApiOperation({ summary: 'Order the items inside the list.' })
  async order(
    @Param('listId', ParseIntPipe) listId: number,
    @Body() orderItemsDto: OrderItemsDto,
  ): Promise<ItemResponseDto[]> {
    const items = await this.itemsService.order(listId, orderItemsDto);
    return items.map((item) => ItemResponseDto.fromEntity(item));
  }
}
