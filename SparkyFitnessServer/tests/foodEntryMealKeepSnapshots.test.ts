import { vi, beforeEach, describe, expect, it } from 'vitest';

const fakeClient = vi.hoisted(() => ({
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../db/poolManager.js', () => ({
  getClient: vi.fn(async () => fakeClient),
  getSystemClient: vi.fn(),
}));
vi.mock('../models/foodRepository.js', () => ({
  default: {
    bulkCreateFoodEntries: vi.fn(),
    getFoodById: vi.fn(),
    getFoodVariantById: vi.fn(),
  },
}));
vi.mock('../models/foodEntryMealRepository.js', () => ({
  default: {
    createFoodEntryMealWithClient: vi.fn(),
    findFoodEntryMealByClientId: vi.fn(),
  },
}));
vi.mock('../models/mealRepository.js', () => ({
  default: { getMealById: vi.fn() },
}));
vi.mock('../config/logging.js', () => ({ log: vi.fn() }));

import { createFoodEntryMeal } from '../services/foodEntryService.js';
import foodRepository from '../models/foodRepository.js';
import foodEntryMealRepository from '../models/foodEntryMealRepository.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const repo = vi.mocked(foodEntryMealRepository);
const foods = vi.mocked(foodRepository);

// A logged food whose library food was deleted since: only its stored
// nutrition is left.
const deletedFood = {
  food_id: 'gone-food',
  variant_id: 'gone-variant',
  food_name: 'Grandma soup',
  quantity: 2,
  unit: 'serving',
  serving_size: 1,
  serving_unit: 'serving',
  calories: 150,
  protein: 8,
};

const request = (extra: object) =>
  ({
    user_id: USER_ID,
    meal_type_id: 'mt-1',
    entry_date: '2026-11-29',
    name: 'Lunch',
    quantity: 1,
    unit: 'serving',
    foods: [deletedFood],
    _clientMealModelVersion: 2,
    ...extra,
  }) as never;

const created = { id: 'new-meal', user_id: USER_ID, meal_type_id: 'mt-1' };

function createdEntries() {
  return foods.bulkCreateFoodEntries.mock.calls[0]?.[0] as
    Record<string, unknown>[] | undefined;
}

describe('createFoodEntryMeal keeping stored food snapshots (undo, copy)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeClient.query.mockResolvedValue({ rows: [], rowCount: 0 });
    repo.createFoodEntryMealWithClient.mockResolvedValue(created as never);
    foods.getFoodById.mockResolvedValue(null as never);
    foods.getFoodVariantById.mockResolvedValue(null as never);
    foods.bulkCreateFoodEntries.mockResolvedValue(undefined as never);
  });

  it('keeps a food deleted from the library, with its stored nutrition', async () => {
    await createFoodEntryMeal(
      USER_ID,
      USER_ID,
      request({ keep_food_snapshots: true })
    );

    const entries = createdEntries();
    expect(entries).toHaveLength(1);
    expect(entries![0]).toMatchObject({
      food_id: null,
      variant_id: null,
      food_name: 'Grandma soup',
      calories: 150,
      protein: 8,
      quantity: 2,
      food_entry_meal_id: 'new-meal',
      entry_date: '2026-11-29',
    });
    expect(fakeClient.query.mock.calls.map((c) => String(c[0]))).toEqual([
      'BEGIN',
      'COMMIT',
    ]);
  });

  it('still drops the deleted food without the flag (library refresh)', async () => {
    await createFoodEntryMeal(USER_ID, USER_ID, request({}));
    expect(createdEntries()).toBeUndefined();
  });

  it('passes the meal photos to the insert', async () => {
    await createFoodEntryMeal(
      USER_ID,
      USER_ID,
      request({
        keep_food_snapshots: true,
        images: ['/uploads/food_entry_meals/old-meal/a.jpg'],
      })
    );
    expect(repo.createFoodEntryMealWithClient).toHaveBeenCalledWith(
      fakeClient,
      expect.objectContaining({
        images: ['/uploads/food_entry_meals/old-meal/a.jpg'],
      }),
      USER_ID
    );
  });

  it('rejects a bad stored row before writing anything', async () => {
    await expect(
      createFoodEntryMeal(
        USER_ID,
        USER_ID,
        request({
          keep_food_snapshots: true,
          foods: [{ ...deletedFood, calories: -1 }],
        })
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fakeClient.query).not.toHaveBeenCalled();
  });
});
