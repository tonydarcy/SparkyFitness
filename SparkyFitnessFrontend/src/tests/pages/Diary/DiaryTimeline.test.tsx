import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import DiaryTimeline from '@/pages/Diary/DiaryTimeline';
import type { FoodEntry } from '@/types/food';
import type { FoodEntryMeal } from '@/types/meal';
import { useDiarySelection } from '@/hooks/Diary/useDiarySelection';

jest.mock('react-i18next', () =>
  jest.requireActual('@/tests/mocks/reactI18next')
);

jest.mock('@/contexts/PreferencesContext', () => ({
  usePreferences: () => ({
    timeFormat: '24h',
    energyUnit: 'kcal',
    convertEnergy: (value: number) => value,
    getDateRelationToToday: () => 'today',
  }),
}));

jest.mock('@/components/FoodSearch/FoodSearch', () => ({
  __esModule: true,
  default: () => null,
}));

const food = (id: string, name: string, time: string) =>
  ({
    id,
    food_name: name,
    meal_type: 'breakfast',
    meal_type_id: 'b',
    entry_date: '2026-05-15',
    entry_time: time,
    quantity: 1,
    unit: 'g',
  }) as unknown as FoodEntry;

const loggedMeal = {
  id: 'm1',
  name: 'Smoothie bowl',
  meal_type: 'breakfast',
  meal_type_id: 'b',
  entry_date: '2026-05-15',
  entry_time: '08:30',
  quantity: 1,
  unit: 'serving',
} as unknown as FoodEntryMeal;

const foods = [
  food('f1', 'Coffee', '08:00'),
  food('f2', 'Toast', '08:10'),
  food('f3', 'Apple', '10:00'),
];

const Harness = ({ onEditEntry }: { onEditEntry: jest.Mock }) => {
  const selection = useDiarySelection('2026-05-15', foods, [loggedMeal]);
  return (
    <>
      <button type="button" onClick={selection.start}>
        Start selecting
      </button>
      <output data-testid="picked">
        {selection.items.map((item) => item.entry.id).join(',')}
      </output>
      <DiaryTimeline
        selectedDate="2026-05-15"
        foodEntries={foods}
        foodEntryMeals={[loggedMeal]}
        mealTypes={[
          { name: 'breakfast', sort_order: 0, default_time: '08:00' },
        ]}
        onFoodSelect={jest.fn()}
        onEditEntry={onEditEntry}
        onRemoveEntry={jest.fn()}
        getEntryNutrition={() => ({
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
        })}
        selection={selection}
      />
    </>
  );
};

describe('DiaryTimeline select mode', () => {
  it('picks foods and logged meals instead of opening them', () => {
    const onEditEntry = jest.fn();
    render(<Harness onEditEntry={onEditEntry} />);

    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start selecting' }));

    fireEvent.click(screen.getByText('Coffee'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Apple' }));
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Smoothie bowl' })
    );

    expect(onEditEntry).not.toHaveBeenCalled();
    // Logged meals first, then foods, in diary order.
    expect(screen.getByTestId('picked')).toHaveTextContent('m1,f1,f3');
    // Edit and delete buttons leave while selecting.
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
