import { renderHook, waitFor, act } from '@testing-library/react-native';
import Toast from 'react-native-toast-message';
import { useDiaryFoodActions } from '../../src/hooks/useDiaryFoodActions';
import {
  createFoodEntry,
  deleteFoodEntry,
  moveFoodEntry,
} from '../../src/services/api/foodEntriesApi';
import {
  deleteFoodEntryMeal,
  getFoodEntryMealWithComponents,
  updateFoodEntryMeal,
} from '../../src/services/api/foodEntryMealsApi';
import type { FoodEntry } from '../../src/types/foodEntries';
import type { FoodEntryMeal } from '../../src/types/foodEntryMeals';
import {
  createTestQueryClient,
  createQueryWrapper,
  type QueryClient,
} from './queryTestUtils';

jest.mock('../../src/services/api/foodEntriesApi', () => ({
  createFoodEntry: jest.fn(),
  deleteFoodEntry: jest.fn(),
  moveFoodEntry: jest.fn(),
}));

jest.mock('../../src/services/api/foodEntryMealsApi', () => ({
  createFoodEntryMeal: jest.fn(),
  deleteFoodEntryMeal: jest.fn(),
  getFoodEntryMealWithComponents: jest.fn(),
  updateFoodEntryMeal: jest.fn(),
}));

jest.mock('react-native-toast-message', () => ({
  show: jest.fn(),
  hide: jest.fn(),
}));

const food = {
  id: 'f1',
  food_id: 'lib1',
  variant_id: 'v1',
  food_name: 'Toast',
  quantity: 2,
  unit: 'slice',
  serving_size: 1,
  serving_unit: 'slice',
  calories: 80,
  meal_type: 'breakfast',
  meal_type_id: 'b',
  entry_date: '2026-11-29',
  entry_time: '07:30',
} as unknown as FoodEntry;

const loggedMealRow = {
  id: 'm1',
  food_entry_meal_id: 'm1',
  food_name: 'Salad',
  quantity: 1,
  unit: 'serving',
  meal_type: 'lunch',
  meal_type_id: 'l',
  entry_date: '2026-11-29',
  entry_time: '12:00',
} as unknown as FoodEntry;

const meal = {
  id: 'm1',
  name: 'Salad',
  meal_type: 'lunch',
  entry_date: '2026-11-29',
  entry_time: '12:00',
  quantity: 1,
  unit: 'serving',
  foods: [{ food_id: 'lib2', quantity: 100, unit: 'g' }],
} as unknown as FoodEntryMeal;

const lastToast = () =>
  (Toast.show as jest.Mock).mock.calls.at(-1)?.[0] as {
    type: string;
    text1: string;
    props?: { onPress: () => void };
  };

describe('useDiaryFoodActions', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = createTestQueryClient();
    (getFoodEntryMealWithComponents as jest.Mock).mockResolvedValue(meal);
  });

  afterEach(() => queryClient.clear());

  const render = () =>
    renderHook(
      () =>
        useDiaryFoodActions({
          ownMealTypeId: (entry) => entry.meal_type_id,
        }),
      { wrapper: createQueryWrapper(queryClient) }
    );

  test('moves foods and logged meals, and the toast undoes it', async () => {
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.move(
        [food, loggedMealRow],
        { date: '2026-11-30', mealTypeIdFor: () => 'd', time: '19:00' },
        onDone
      );
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());

    expect(moveFoodEntry).toHaveBeenCalledWith(
      'f1',
      expect.objectContaining({
        entry_date: '2026-11-30',
        meal_type_id: 'd',
        entry_time: '19:00',
        calories: 80,
      })
    );
    expect(updateFoodEntryMeal).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({
        entry_date: '2026-11-30',
        meal_type_id: 'd',
        entry_time: '19:00',
        foods: [expect.objectContaining({ food_id: 'lib2', quantity: 100 })],
      })
    );
    expect(lastToast()).toMatchObject({
      type: 'success',
      text1: '2 items moved',
    });

    act(() => lastToast().props?.onPress());
    await waitFor(() => expect(moveFoodEntry).toHaveBeenCalledTimes(2));
    expect(moveFoodEntry).toHaveBeenLastCalledWith(
      'f1',
      expect.objectContaining({
        entry_date: '2026-11-29',
        meal_type_id: 'b',
        entry_time: '07:30',
      })
    );
    await waitFor(() =>
      expect(updateFoodEntryMeal).toHaveBeenLastCalledWith(
        'm1',
        expect.objectContaining({ entry_date: '2026-11-29', meal_type_id: 'l' })
      )
    );
  });

  test('deletes and brings a deleted food back as a copy', async () => {
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.remove([food, loggedMealRow], onDone);
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(deleteFoodEntry).toHaveBeenCalledWith('f1');
    expect(deleteFoodEntryMeal).toHaveBeenCalledWith('m1');

    act(() => lastToast().props?.onPress());
    await waitFor(() =>
      expect(createFoodEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          food_id: 'lib1',
          entry_date: '2026-11-29',
          meal_type_id: 'b',
        })
      )
    );
  });

  test('scales portions, and reports a partial failure', async () => {
    (moveFoodEntry as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.scale([food, loggedMealRow], 2, onDone);
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(updateFoodEntryMeal).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ quantity: 2 })
    );
    expect(lastToast()).toMatchObject({
      type: 'error',
      text1: 'Changed 1 of 2 portions',
    });
  });
});
