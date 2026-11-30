import request from 'supertest';
import {
  createItem,
  createList,
  createTestApp,
  type ItemJson,
  type ListJson,
  pickUpItem,
  type TestApp,
} from './helpers.js';

// The IDs of the items that a reorder test sets up, to build orders from
interface Ids {
  first: number;
  second: number;
  other: number;
}

describe('Items (e2e)', () => {
  let app: TestApp;

  beforeEach(async () => {
    app = await createTestApp();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  describe('POST /lists/:listId/items', () => {
    it('creates an item, not picked up yet, and returns it', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const response = await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send({ description: 'Gorgonzola' })
        .expect(201);

      expect(response.body).toEqual({
        itemId: expect.any(Number),
        description: 'Gorgonzola',
        createdAt: expect.any(String),
        pickedUpAt: null,
        position: 0,
      });
      expect(new Date(response.body.createdAt).toString()).not.toBe(
        'Invalid Date',
      );
    });

    it('trims leading and trailing whitespaces from the description', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const response = await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send({ description: '  Gorgonzola  ' })
        .expect(201);

      expect(response.body.description).toBe('Gorgonzola');
    });

    it.each([
      { name: '1 character', description: 'a' },
      { name: '1500 characters', description: 'a'.repeat(1500) },
    ])('accepts a description of $name', async ({ description }) => {
      const list = await createList(app, 'Leroy Merlin');

      const response = await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send({ description })
        .expect(201);

      expect(response.body.description).toBe(description);
    });

    it('gives a different ID to each item of a list', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');

      expect(second.itemId).not.toBe(first.itemId);
    });

    it('makes the item retrievable', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      expect(found.body).toEqual(created);
    });

    it('counts the items of each list separately', async () => {
      const target = await createList(app, 'Leroy Merlin');
      const other = await createList(app, 'Pharmacy');

      await createItem(app, target.listId, 'Gorgonzola');
      await createItem(app, target.listId, 'Bread');
      await createItem(app, other.listId, 'Aspirin');

      const targetAfter = await request(app.getHttpServer())
        .get(`/api/lists/${target.listId}`)
        .expect(200);
      const otherAfter = await request(app.getHttpServer())
        .get(`/api/lists/${other.listId}`)
        .expect(200);

      expect((targetAfter.body as ListJson).itemCount).toBe(2);
      expect((otherAfter.body as ListJson).itemCount).toBe(1);
    });

    it('puts the new item last, even after a reorder', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send({ itemIds: [second.itemId, first.itemId] })
        .expect(200);

      const created = await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send({ description: 'Aspirin' })
        .expect(201);

      expect((created.body as ItemJson).position).toBe(2);
      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      expect(response.body).toEqual([
        { ...second, position: 0 },
        { ...first, position: 1 },
        created.body,
      ]);
    });

    it('gives consecutive positions to new items', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      expect([first.position, second.position, third.position]).toEqual([
        0, 1, 2,
      ]);
    });

    it('puts the new item after the last one, even after a deletion', async () => {
      // Counting the items would give 2, the position of `third`
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');
      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${first.itemId}`)
        .expect(200);

      const created = await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send({ description: 'Milk' })
        .expect(201);

      expect((created.body as ItemJson).position).toBe(third.position + 1);
    });

    it.each([
      { condition: 'the description is missing', body: {} },
      { condition: 'the description is empty', body: { description: '' } },
      {
        condition:
          'the description is only whitespaces (trimmed to empty before validation)',
        body: { description: '   ' },
      },
      {
        condition: 'the description has 1501 characters',
        body: { description: 'a'.repeat(1501) },
      },
      { condition: 'the description is a number', body: { description: 123 } },
      { condition: 'the description is null', body: { description: null } },
      {
        condition: 'the body has an unknown field',
        body: { description: 'x', foo: 1 },
      },
    ])('rejects with 400 when $condition', async ({ body }) => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .send(body)
        .expect(400);
    });

    it('rejects a request without a body with 400', async () => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .post(`/api/lists/${list.listId}/items`)
        .expect(400);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .post('/api/lists/9999/items')
        .send({ description: 'Gorgonzola' })
        .expect(404);
    });

    it('returns 400 when the list ID is not an integer', async () => {
      await request(app.getHttpServer())
        .post('/api/lists/abc/items')
        .send({ description: 'Gorgonzola' })
        .expect(400);
    });
  });

  describe('GET /lists/:listId/items', () => {
    it('returns an empty array when the list has no items', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);

      expect(response.body).toEqual([]);
    });

    it('returns the items of the list in creation order', async () => {
      const list = await createList(app, 'Leroy Merlin');
      // Not created in alphabetical order, so a sort by description would be noticed
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);

      expect(response.body).toEqual([first, second, third]);
    });

    it('includes the items that have been picked up', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const notPickedUp = await createItem(app, list.listId, 'Gorgonzola');
      const toPickUp = await createItem(app, list.listId, 'Bread');
      const pickedUp = await pickUpItem(app, list.listId, toPickUp.itemId);

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);

      expect(response.body).toEqual([notPickedUp, pickedUp]);
      expect(response.body[1].pickedUpAt).not.toBeNull();
    });

    it('returns only the items of that list', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const otherList = await createList(app, 'Pharmacy');
      const item = await createItem(app, list.listId, 'Gorgonzola');
      const otherItem = await createItem(app, otherList.listId, 'Aspirin');

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      const otherResponse = await request(app.getHttpServer())
        .get(`/api/lists/${otherList.listId}/items`)
        .expect(200);

      expect(response.body).toEqual([item]);
      expect(otherResponse.body).toEqual([otherItem]);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .get('/api/lists/9999/items')
        .expect(404);
    });

    it('returns 400 when the list ID is not an integer', async () => {
      await request(app.getHttpServer())
        .get('/api/lists/abc/items')
        .expect(400);
    });
  });

  describe('GET /lists/:listId/items/:itemId', () => {
    it('finds an item by ID', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      expect(found.body).toEqual(created);
    });

    it('finds the requested item among several', async () => {
      const list = await createList(app, 'Leroy Merlin');
      await createItem(app, list.listId, 'Gorgonzola');
      const wanted = await createItem(app, list.listId, 'Bread');
      await createItem(app, list.listId, 'Aspirin');

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${wanted.itemId}`)
        .expect(200);

      expect(found.body).toEqual(wanted);
    });

    it('shows when the item was picked up', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');
      const pickedUp = await pickUpItem(app, list.listId, created.itemId);

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      expect(found.body).toEqual(pickedUp);
      expect(found.body.pickedUpAt).not.toBeNull();
    });

    it('does not find an item through another list', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const otherList = await createList(app, 'Pharmacy');
      const item = await createItem(app, list.listId, 'Gorgonzola');

      await request(app.getHttpServer())
        .get(`/api/lists/${otherList.listId}/items/${item.itemId}`)
        .expect(404);
    });

    it('returns 404 when the item does not exist in the list', async () => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/9999`)
        .expect(404);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .get('/api/lists/9999/items/1')
        .expect(404);
    });

    it.each([
      { name: 'list', path: '/api/lists/abc/items/1' },
      { name: 'item', path: '/api/lists/1/items/abc' },
    ])('returns 400 when the $name ID is not an integer', async ({ path }) => {
      await request(app.getHttpServer()).get(path).expect(400);
    });
  });

  describe('PATCH /lists/:listId/items/:itemId', () => {
    it('updates the description and returns the updated item', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ description: 'Bread' })
        .expect(200);

      // Everything but the description is unchanged
      expect(response.body).toEqual({ ...created, description: 'Bread' });
    });

    it('persists the change', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');
      await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ description: 'Bread' })
        .expect(200);

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      expect(found.body).toEqual({ ...created, description: 'Bread' });
    });

    it('trims leading and trailing whitespaces from the description', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ description: '  Bread  ' })
        .expect(200);

      expect(response.body.description).toBe('Bread');
    });

    it.each([
      { name: '1 character', description: 'a' },
      { name: '1500 characters', description: 'a'.repeat(1500) },
    ])('accepts a description of $name', async ({ description }) => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ description })
        .expect(200);

      expect(response.body.description).toBe(description);
    });

    it('marks the item as picked up', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ pickedUp: true })
        .expect(200);

      expect(response.body).toEqual({
        ...created,
        pickedUpAt: expect.any(String),
      });
      expect(new Date(response.body.pickedUpAt).toString()).not.toBe(
        'Invalid Date',
      );
      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);
      expect(found.body).toEqual(response.body);
    });

    it('marks a picked-up item as not picked up', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');
      await pickUpItem(app, list.listId, created.itemId);

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ pickedUp: false })
        .expect(200);

      expect(response.body).toEqual({ ...created, pickedUpAt: null });
    });

    it('keeps the original timestamp when picking up an item again', async () => {
      // Only fake the clock's Date: faking timers would stall the HTTP requests
      vi.useFakeTimers({ toFake: ['Date'] });

      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      vi.setSystemTime(new Date('2030-01-01T10:00:00.000Z'));
      const first = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ pickedUp: true })
        .expect(200);

      vi.setSystemTime(new Date('2030-01-01T11:00:00.000Z'));
      const second = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ pickedUp: true })
        .expect(200);

      // Checking the first timestamp proves the clock was really faked
      expect(first.body.pickedUpAt).toBe('2030-01-01T10:00:00.000Z');
      expect(second.body.pickedUpAt).toBe('2030-01-01T10:00:00.000Z');
    });

    it('applies the description and the picked-up state together', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send({ description: 'Bread', pickedUp: true })
        .expect(200);

      expect(response.body).toEqual({
        ...created,
        description: 'Bread',
        pickedUpAt: expect.any(String),
      });
    });

    it('only changes the targeted item and keeps the order', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${second.itemId}`)
        .send({ description: 'Baguette' })
        .expect(200);

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      expect(response.body).toEqual([
        first,
        { ...second, description: 'Baguette' },
        third,
      ]);
    });

    it.each([
      { name: 'an empty object', body: {} },
      { name: 'no body', body: undefined },
    ])('leaves the item unchanged when given $name', async ({ body }) => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send(body)
        .expect(200);

      expect(response.body).toEqual(created);
    });

    it.each([
      { condition: 'the description is empty', body: { description: '' } },
      {
        condition:
          'the description is only whitespaces (trimmed to empty before validation)',
        body: { description: '   ' },
      },
      {
        condition: 'the description has 1501 characters',
        body: { description: 'a'.repeat(1501) },
      },
      { condition: 'the description is a number', body: { description: 123 } },
      // An omitted field means "keep it", but an explicit null is rejected
      { condition: 'the description is null', body: { description: null } },
      {
        condition: 'the body has an unknown field',
        body: { description: 'x', foo: 1 },
      },
      { condition: 'pickedUp is not a boolean', body: { pickedUp: 'yes' } },
      { condition: 'pickedUp is null', body: { pickedUp: null } },
    ])('rejects with 400 when $condition', async ({ body }) => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/${created.itemId}`)
        .send(body)
        .expect(400);
    });

    it('returns 404 when the item does not exist in the list', async () => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .patch(`/api/lists/${list.listId}/items/9999`)
        .send({ description: 'Bread' })
        .expect(404);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .patch('/api/lists/9999/items/1')
        .send({ description: 'Bread' })
        .expect(404);
    });

    it('does not modify an item through another list', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const otherList = await createList(app, 'Pharmacy');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      await request(app.getHttpServer())
        .patch(`/api/lists/${otherList.listId}/items/${created.itemId}`)
        .send({ description: 'Bread' })
        .expect(404);

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);
      expect(found.body).toEqual(created);
    });

    it.each([
      { name: 'list', path: '/api/lists/abc/items/1' },
      { name: 'item', path: '/api/lists/1/items/abc' },
    ])('returns 400 when the $name ID is not an integer', async ({ path }) => {
      await request(app.getHttpServer())
        .patch(path)
        .send({ description: 'Bread' })
        .expect(400);
    });
  });

  describe('DELETE /lists/:listId/items/:itemId', () => {
    it('returns the deleted item', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      const response = await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      expect(response.body).toEqual(created);
    });

    it('makes the item unavailable afterwards', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');
      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(404);
    });

    it('only removes the targeted item and keeps the order', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${second.itemId}`)
        .expect(200);

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      expect(response.body).toEqual([first, third]);
    });

    it('returns 404 when deleting the same item twice', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const created = await createItem(app, list.listId, 'Gorgonzola');
      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);

      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(404);
    });

    it('decrements the item count of that list only', async () => {
      const target = await createList(app, 'Leroy Merlin');
      const other = await createList(app, 'Pharmacy');
      await createItem(app, target.listId, 'Gorgonzola');
      const toDelete = await createItem(app, target.listId, 'Bread');
      await createItem(app, other.listId, 'Aspirin');

      await request(app.getHttpServer())
        .delete(`/api/lists/${target.listId}/items/${toDelete.itemId}`)
        .expect(200);

      const targetAfter = await request(app.getHttpServer())
        .get(`/api/lists/${target.listId}`)
        .expect(200);
      const otherAfter = await request(app.getHttpServer())
        .get(`/api/lists/${other.listId}`)
        .expect(200);
      expect((targetAfter.body as ListJson).itemCount).toBe(1);
      expect((otherAfter.body as ListJson).itemCount).toBe(1);
    });

    it('does not delete an item through another list', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const otherList = await createList(app, 'Pharmacy');
      const created = await createItem(app, list.listId, 'Gorgonzola');

      await request(app.getHttpServer())
        .delete(`/api/lists/${otherList.listId}/items/${created.itemId}`)
        .expect(404);

      const found = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items/${created.itemId}`)
        .expect(200);
      expect(found.body).toEqual(created);
    });

    it('returns 404 when the item does not exist in the list', async () => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/9999`)
        .expect(404);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .delete('/api/lists/9999/items/1')
        .expect(404);
    });

    it.each([
      { name: 'list', path: '/api/lists/abc/items/1' },
      { name: 'item', path: '/api/lists/1/items/abc' },
    ])('returns 400 when the $name ID is not an integer', async ({ path }) => {
      await request(app.getHttpServer()).delete(path).expect(400);
    });
  });

  describe('PUT /lists/:listId/items/order', () => {
    it('reorders the items and returns them in the new order', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      const response = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send({ itemIds: [third.itemId, first.itemId, second.itemId] })
        .expect(200);

      expect(response.body).toEqual([
        { ...third, position: 0 },
        { ...first, position: 1 },
        { ...second, position: 2 },
      ]);
    });

    it('persists the new order', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');

      const reordered = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send({ itemIds: [third.itemId, first.itemId, second.itemId] })
        .expect(200);

      const response = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      expect(response.body).toEqual(reordered.body);
    });

    it('gives the same result when the same request is sent twice', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const body = { itemIds: [second.itemId, first.itemId] };

      const once = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send(body)
        .expect(200);
      const twice = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send(body)
        .expect(200);

      expect(twice.body).toEqual(once.body);
    });

    it('accepts an empty array for an empty list', async () => {
      const list = await createList(app, 'Leroy Merlin');

      const response = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send({ itemIds: [] })
        .expect(200);

      expect(response.body).toEqual([]);
    });

    // The list holds `first` and `second`; `other` belongs to another list.
    // A stale client (items added or deleted meanwhile) and a buggy client send
    // the same kind of order: the backend cannot tell them apart.
    it.each([
      {
        condition: 'the order is empty (but the list is not)',
        itemIds: () => [],
      },
      {
        condition: 'an item of the list is missing',
        itemIds: (ids: Ids) => [ids.second],
      },
      {
        condition: 'the order has an extra item that does not exist',
        itemIds: (ids: Ids) => [ids.second, ids.first, 9999],
      },
      {
        condition: 'an item of another list replaces an item of the list',
        itemIds: (ids: Ids) => [ids.second, ids.other],
      },
    ])(
      'rejects with 422 and leaves both lists unchanged when $condition',
      async ({ itemIds }) => {
        const list = await createList(app, 'Leroy Merlin');
        const otherList = await createList(app, 'Pharmacy');
        const first = await createItem(app, list.listId, 'Gorgonzola');
        const second = await createItem(app, list.listId, 'Bread');
        const other = await createItem(app, otherList.listId, 'Aspirin');
        const ids: Ids = {
          first: first.itemId,
          second: second.itemId,
          other: other.itemId,
        };

        await request(app.getHttpServer())
          .put(`/api/lists/${list.listId}/items/order`)
          .send({ itemIds: itemIds(ids) })
          .expect(422);

        const response = await request(app.getHttpServer())
          .get(`/api/lists/${list.listId}/items`)
          .expect(200);
        expect(response.body).toEqual([first, second]);
        const otherResponse = await request(app.getHttpServer())
          .get(`/api/lists/${otherList.listId}/items`)
          .expect(200);
        expect(otherResponse.body).toEqual([other]);
      },
    );

    it('numbers the positions again without the gap left by a deleted item', async () => {
      const list = await createList(app, 'Leroy Merlin');
      const first = await createItem(app, list.listId, 'Gorgonzola');
      const second = await createItem(app, list.listId, 'Bread');
      const third = await createItem(app, list.listId, 'Aspirin');
      await request(app.getHttpServer())
        .delete(`/api/lists/${list.listId}/items/${second.itemId}`)
        .expect(200);

      // Verify that the deletion leaves a gap, otherwise this test proves nothing
      const before = await request(app.getHttpServer())
        .get(`/api/lists/${list.listId}/items`)
        .expect(200);
      expect((before.body as ItemJson[]).map((item) => item.position)).toEqual([
        0, 2,
      ]);

      const response = await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send({ itemIds: [third.itemId, first.itemId] })
        .expect(200);

      expect(response.body).toEqual([
        { ...third, position: 0 },
        { ...first, position: 1 },
      ]);
    });

    it.each([
      { condition: 'itemIds is missing', body: {} },
      { condition: 'itemIds is null', body: { itemIds: null } },
      { condition: 'itemIds is a number', body: { itemIds: 1 } },
      { condition: 'itemIds holds a string', body: { itemIds: [1, 'a'] } },
      { condition: 'itemIds holds a non-integer', body: { itemIds: [1.5] } },
      { condition: 'itemIds holds a duplicate', body: { itemIds: [1, 2, 1] } },
      {
        condition: 'the body has an unknown field',
        body: { itemIds: [], foo: 1 },
      },
    ])('rejects with 400 when $condition', async ({ body }) => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .send(body)
        .expect(400);
    });

    it('rejects a request without a body with 400', async () => {
      const list = await createList(app, 'Leroy Merlin');

      await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/order`)
        .expect(400);
    });

    it('returns 404 when the list does not exist', async () => {
      await request(app.getHttpServer())
        .put('/api/lists/9999/items/order')
        .send({ itemIds: [] })
        .expect(404);
    });

    it('returns 400 when the list ID is not an integer', async () => {
      await request(app.getHttpServer())
        .put('/api/lists/abc/items/order')
        .send({ itemIds: [] })
        .expect(400);
    });

    it('does not answer on the path of an item', async () => {
      // Guards against a route declared as ':itemId' instead of 'order'
      const list = await createList(app, 'Leroy Merlin');
      const item = await createItem(app, list.listId, 'Gorgonzola');

      await request(app.getHttpServer())
        .put(`/api/lists/${list.listId}/items/${item.itemId}`)
        .send({ itemIds: [] })
        .expect(404);
    });
  });
});
