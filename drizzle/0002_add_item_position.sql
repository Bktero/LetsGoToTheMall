ALTER TABLE `items` ADD `position` integer DEFAULT 0 NOT NULL;

--> statement-breakpoint

UPDATE items SET position = positioned.position
FROM (
  SELECT item_id,
         row_number() OVER (PARTITION BY list_id ORDER BY item_id) - 1 AS position
  FROM items
) AS positioned
WHERE items.item_id = positioned.item_id;
