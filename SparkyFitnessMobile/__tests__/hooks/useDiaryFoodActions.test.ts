import { renderHook, waitFor, act } from '@testing-library/react-native';
import Toast from 'react-native-toast-message';
import { useDiaryFoodActions } from '../../src/hooks/useDiaryFoodActions';
import {
  createFoodEntry,
  deleteFoodEntry,
  moveFoodEntry,
  updateFoodEntry,
} from '../../src/services/api/foodEntriesApi';
import {
  deleteFoodEntryMeal,
  getFoodEntryMealWithComponents,
  updateFoodEntryMeal,
} from '../../src/services/api/foodEntryMealsApi';
import type { FoodEntry } from '../../src/types/foodEntries';
import { serverConfigsQueryKey } from '../../src/hooks/queryKeys';
import { bumpAccountGeneration } from '../../src/offline/accountGeneration';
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
  updateFoodEntry: jest.fn(),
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

const server = { id: 'srv1', url: 'https://example.test' } as never;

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
    (moveFoodEntry as jest.Mock).mockResolvedValue(food);
    (updateFoodEntryMeal as jest.Mock).mockResolvedValue(meal);
    (deleteFoodEntry as jest.Mock).mockResolvedValue(undefined);
    (deleteFoodEntryMeal as jest.Mock).mockResolvedValue(undefined);
    (createFoodEntry as jest.Mock).mockResolvedValue(food);
    queryClient.setQueryData(serverConfigsQueryKey, { activeConfig: server });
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
      }),
      server
    );
    expect(updateFoodEntryMeal).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({
        entry_date: '2026-11-30',
        meal_type_id: 'd',
        entry_time: '19:00',
        foods: [expect.objectContaining({ food_id: 'lib2', quantity: 100 })],
      }),
      server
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
      }),
      server
    );
    await waitFor(() =>
      expect(updateFoodEntryMeal).toHaveBeenLastCalledWith(
        'm1',
        expect.objectContaining({
          entry_date: '2026-11-29',
          meal_type_id: 'l',
        }),
        server
      )
    );
    await waitFor(() =>
      expect(lastToast()).toMatchObject({ type: 'success', text1: 'Undone' })
    );
  });

  test('counts a row it cannot place as failed', async () => {
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.move(
        [food, loggedMealRow],
        {
          date: '2026-11-30',
          mealTypeIdFor: (entry) => (entry.id === 'f1' ? 'd' : undefined),
          time: null,
        },
        onDone
      );
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(lastToast()).toMatchObject({
      type: 'error',
      text1: 'Moved 1 of 2',
    });
  });

  test('sends nothing while the server on screen is not known', () => {
    queryClient.setQueryData(serverConfigsQueryKey, { activeConfig: null });
    const { result } = render();
    let started = true;
    act(() => {
      started = result.current.remove([food]);
    });
    expect(started).toBe(false);
    expect(deleteFoodEntry).not.toHaveBeenCalled();
    expect(lastToast()).toMatchObject({ type: 'error' });
  });

  test('stops an Undo once another account took over', async () => {
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.remove([food], onDone);
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    bumpAccountGeneration();
    act(() => lastToast().props?.onPress());
    await waitFor(() =>
      expect(lastToast()).toMatchObject({
        type: 'error',
        text1: 'Could not undo all of it',
      })
    );
    expect(createFoodEntry).not.toHaveBeenCalled();
  });

  test('deletes and brings a deleted food back as a copy', async () => {
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.remove([food, loggedMealRow], onDone);
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(deleteFoodEntry).toHaveBeenCalledWith('f1', server);
    expect(deleteFoodEntryMeal).toHaveBeenCalledWith('m1', server);

    act(() => lastToast().props?.onPress());
    await waitFor(() =>
      expect(createFoodEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          food_id: 'lib1',
          entry_date: '2026-11-29',
          meal_type_id: 'b',
        }),
        server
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
    // A meal with no yield of its own keeps its foods as sent, so they are
    // scaled with it.
    expect(updateFoodEntryMeal).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({
        quantity: 2,
        foods: [expect.objectContaining({ quantity: 200 })],
      }),
      server
    );
    expect(lastToast()).toMatchObject({
      type: 'error',
      text1: 'Changed 1 of 2 portions',
    });
  });

  test('sets entry_time on foods and logged meals, and Undo restores previous times', async () => {
    (updateFoodEntry as jest.Mock).mockResolvedValue(food);
    const { result } = render();
    const onDone = jest.fn();
    act(() => {
      result.current.setTime([food, loggedMealRow], '14:30', onDone);
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());

    expect(updateFoodEntry).toHaveBeenCalledWith(
      'f1',
      { entry_time: '14:30' },
      server
    );
    expect(updateFoodEntryMeal).toHaveBeenCalledWith(
      'm1',
      { entry_time: '14:30' },
      server
    );
    expect(lastToast()).toMatchObject({
      type: 'success',
      text1: 'Time updated for 2 items',
    });

    act(() => lastToast().props?.onPress());
    await waitFor(() => expect(updateFoodEntry).toHaveBeenCalledTimes(2));
    expect(updateFoodEntry).toHaveBeenLastCalledWith(
      'f1',
      { entry_time: '07:30' },
      server
    );
    await waitFor(() =>
      expect(updateFoodEntryMeal).toHaveBeenLastCalledWith(
        'm1',
        { entry_time: '12:00' },
        server
      )
    );
    await waitFor(() =>
      expect(lastToast()).toMatchObject({ type: 'success', text1: 'Undone' })
    );
  });
});
