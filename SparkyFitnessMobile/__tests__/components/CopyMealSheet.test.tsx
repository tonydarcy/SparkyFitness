import React, { createRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import CopyMealSheet, {
  type CopyMealSheetRef,
} from '../../src/components/CopyMealSheet';
import DateTimePicker from 'react-native-ui-datepicker';
import { dayToPickerDate } from '@workspace/shared';
import { getTodayDate, addDays } from '../../src/utils/dateUtils';
import i18n, { initializeI18n } from '../../src/localization/i18n';
import { catalogText } from '../helpers/catalogText';

const mockDateChoice = { visible: true, enabled: false, change: jest.fn() };
const mockShortcut = {
  visible: true,
  enabled: false,
  skipPrompt: true,
  change: jest.fn(),
};
jest.mock('../../src/hooks/useCopyTime', () => ({
  useCopyTime: (tool: string) =>
    tool === 'date' ? mockDateChoice : mockShortcut,
}));

jest.mock('../../src/hooks/useMealTypes', () => ({
  useMealTypes: jest.fn(),
}));

jest.mock('../../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: { first_day_of_week: 0 },
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

const defaultMealTypes = [
  { id: 'breakfast-id', name: 'Breakfast', user_id: null },
  { id: 'brunch-id', name: 'Brunch', user_id: 'user1' },
];

const ambiguousMealTypes = [
  { id: 'breakfast-id', name: 'Breakfast', user_id: null },
  { id: 'breakfast-custom', name: 'Breakfast', user_id: 'user2' },
  { id: 'brunch-id', name: 'Brunch', user_id: 'user1' },
];

describe('CopyMealSheet', () => {
  const useMealTypesMock = require('../../src/hooks/useMealTypes')
    .useMealTypes as jest.Mock;

  beforeEach(async () => {
    await initializeI18n('en');
    await i18n.changeLanguage('en');
    jest.clearAllMocks();
    mockDateChoice.enabled = false;
    mockDateChoice.visible = true;
    useMealTypesMock.mockReturnValue({
      mealTypes: defaultMealTypes,
      allMealTypes: defaultMealTypes,
    });
  });

  it('renders the meal copy controls with English labels', () => {
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-id', 'Breakfast')
    );
    expect(view.getByText('Copy meal: Breakfast')).toBeTruthy();
    expect(view.getByText(/^Source date:/)).toBeTruthy();
    expect(view.getByText('Target date')).toBeTruthy();
    expect(view.getByText('Target meal')).toBeTruthy();
    expect(view.getByText('Brunch')).toBeTruthy();
    expect(view.getByText('Copy')).toBeTruthy();
  });

  it('updates copy controls when the mounted sheet changes languages', async () => {
    await i18n.changeLanguage('pl');
    const ref = createRef<CopyMealSheetRef>();
    const screen = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-id', 'Breakfast')
    );

    const plBreakfastTitle = catalogText('pl', 'copyMeal.title', {
      meal: catalogText('pl', 'mealTypes.breakfast'),
    });
    expect(screen.getByText(plBreakfastTitle)).toBeTruthy();
    expect(
      screen.getByText(catalogText('pl', 'copyMeal.targetDate'))
    ).toBeTruthy();
    expect(
      screen.getByText(catalogText('pl', 'copyMeal.targetMeal'))
    ).toBeTruthy();
    expect(screen.getByText(catalogText('pl', 'copyMeal.copy'))).toBeTruthy();

    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(screen.getByText('Copy meal: Breakfast')).toBeTruthy();
    expect(screen.getByText('Target date')).toBeTruthy();
    expect(screen.getByText('Target meal')).toBeTruthy();
    expect(screen.getByText('Copy')).toBeTruthy();

    await act(async () => {
      await i18n.changeLanguage('pl');
    });
    expect(screen.getByText(plBreakfastTitle)).toBeTruthy();
    expect(screen.getByText(catalogText('pl', 'copyMeal.copy'))).toBeTruthy();
  });

  it('keeps custom meal types literal and preserves the copy payload and disabled same slot', () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = addDays(getTodayDate(), -2);
    act(() => ref.current?.present(sourceDate, 'brunch-id', 'Brunch'));
    expect(view.getByText('Copy meal: Brunch')).toBeTruthy();
    const copyButton = view.getByLabelText('Copy');
    fireEvent.press(copyButton);
    expect(onCopy).not.toHaveBeenCalled();
    fireEvent.press(view.getByLabelText('Breakfast'));
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: 'brunch-id',
          targetDate: sourceDate,
          targetMealType: 'breakfast-id',
        },
      ],
      expect.objectContaining({ targetMealTypeId: expect.any(String) })
    );
  });

  it('renders the pending label while copying', () => {
    const ref = createRef<CopyMealSheetRef>();
    const view = render(
      <CopyMealSheet ref={ref} isPending onCopy={jest.fn()} />
    );
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-id', 'Breakfast')
    );
    expect(view.getByText('Copying...')).toBeTruthy();
  });

  it('distinguishes two categories with the same name on both sides of a copy', () => {
    useMealTypesMock.mockReturnValue({
      mealTypes: ambiguousMealTypes,
      allMealTypes: ambiguousMealTypes,
    });
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-custom', 'Breakfast')
    );
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).not.toHaveBeenCalled();
    fireEvent.press(view.getByLabelText('Breakfast (Default)'));
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          sourceMealType: 'breakfast-custom',
          targetMealType: 'breakfast-id',
        }),
      ],
      expect.anything()
    );
  });

  it.each([
    {
      role: 'source',
      hiddenId: 'breakfast-custom',
      sourceId: 'breakfast-custom',
      sourceName: 'Breakfast',
      target: 'Brunch',
    },
    {
      role: 'target',
      hiddenId: 'breakfast-id',
      sourceId: 'brunch-id',
      sourceName: 'Brunch',
      target: 'Breakfast',
    },
  ])(
    'uses IDs even when a hidden category makes the $role name ambiguous',
    ({ hiddenId, sourceId, sourceName, target }) => {
      useMealTypesMock.mockReturnValue({
        mealTypes: ambiguousMealTypes.filter((mt) => mt.id !== hiddenId),
        allMealTypes: ambiguousMealTypes,
      });
      const onCopy = jest.fn();
      const ref = createRef<CopyMealSheetRef>();
      const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
      act(() => ref.current?.present(getTodayDate(), sourceId, sourceName));

      expect(view.getAllByLabelText('Breakfast')).toHaveLength(1);
      fireEvent.press(view.getByLabelText(target));
      fireEvent.press(view.getByLabelText('Copy'));

      expect(onCopy).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            sourceMealType: sourceId,
            targetMealType:
              target === 'Brunch' ? 'brunch-id' : 'breakfast-custom',
          }),
        ],
        expect.anything()
      );
    }
  );

  it('resolves the source title by ID: a custom type named breakfast stays literal', () => {
    useMealTypesMock.mockReturnValue({
      mealTypes: [
        { id: 'breakfast-id', name: 'Breakfast', user_id: null },
        // A CUSTOM type deliberately named with a lowercase system key.
        { id: 'breakfast-custom', name: 'breakfast', user_id: 'user2' },
      ],
    });
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    // Source id = the CUSTOM type -> its literal name wins, never the system
    // "Breakfast" label, and never the first same-named item.
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-custom', 'breakfast')
    );
    expect(view.getByText('Copy meal: breakfast (Custom)')).toBeTruthy();
    expect(view.queryByText('Copy meal: Breakfast')).toBeNull();
  });

  it('keeps the historical source name and requires a visible target after changing days', () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = addDays(getTodayDate(), -1);
    act(() => ref.current?.present(sourceDate, 'hidden-id', 'my old meal'));
    fireEvent.press(view.getByTestId('copy-meal-quick-today'));
    expect(view.getByText('Copy meal: my old meal')).toBeTruthy();
    expect(view.getByLabelText('Copy')).toBeDisabled();
    expect(view.getByText('Choose a target meal')).toBeTruthy();
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).not.toHaveBeenCalled();

    fireEvent.press(view.getByLabelText('Breakfast'));
    expect(view.getByText('Target meal')).toBeTruthy();
    expect(view.getByLabelText('Copy')).toBeEnabled();
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: 'hidden-id',
          targetDate: getTodayDate(),
          targetMealType: 'breakfast-id',
        },
      ],
      { targetMealTypeId: 'breakfast-id', quickTarget: 'today', time: null }
    );
  });

  it('requires a new target if the selected category disappears while open', () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-id', 'Breakfast')
    );
    fireEvent.press(view.getByLabelText('Brunch'));
    expect(view.getByLabelText('Copy')).toBeEnabled();

    useMealTypesMock.mockReturnValue({
      mealTypes: defaultMealTypes.filter((type) => type.id !== 'brunch-id'),
    });
    view.rerender(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    expect(view.getByLabelText('Copy')).toBeDisabled();
    expect(view.getByText('Choose a target meal')).toBeTruthy();
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).not.toHaveBeenCalled();
  });

  it('waits for the saved choice before copying a meal', () => {
    mockDateChoice.visible = false;
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    act(() =>
      ref.current?.present(addDays(getTodayDate(), -1), 'brunch-id', 'Brunch')
    );
    fireEvent.press(view.getByTestId('copy-meal-quick-tomorrow'));
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).not.toHaveBeenCalled();
    mockDateChoice.visible = true;
    mockDateChoice.enabled = true;
    view.rerender(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy.mock.calls[0][0][0].useCurrentTime).toBe(true);
  });

  it('copies to tomorrow, keeping the chosen meal, from the quick targets', () => {
    mockDateChoice.enabled = true;
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = addDays(getTodayDate(), -1);
    act(() => ref.current?.present(sourceDate, 'brunch-id', 'Brunch'));

    expect(view.getByText('Copy to')).toBeTruthy();
    fireEvent.press(view.getByText('Ask again when copying from yesterday'));
    expect(mockShortcut.change).toHaveBeenCalledWith(false, false);
    expect(mockDateChoice.change).not.toHaveBeenCalled();
    fireEvent.press(view.getByTestId('copy-meal-quick-tomorrow'));
    const toggle = view.getByLabelText(
      'Set eaten time to the current time of day'
    );
    // React Native exposes the switch state as "on" on Android and "value" on iOS.
    expect(toggle.props.on ?? toggle.props.value).toBe(true);
    expect(
      view.getByTestId('copy-meal-quick-tomorrow').props.accessibilityState
    ).toEqual({ selected: true });
    fireEvent.press(view.getByLabelText('Copy'));

    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: 'brunch-id',
          targetDate: addDays(getTodayDate(), 1),
          targetMealType: 'brunch-id',
          useCurrentTime: true,
        },
      ],
      expect.objectContaining({ targetMealTypeId: expect.any(String) })
    );
  });

  it('offers Now only for a single food, not a whole meal', () => {
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    act(() =>
      ref.current?.present(addDays(getTodayDate(), -3), 'brunch-id', 'Brunch')
    );

    expect(view.queryByTestId('copy-meal-quick-now')).toBeNull();
    expect(view.getByTestId('copy-meal-quick-today')).toBeTruthy();
    expect(view.getByTestId('copy-meal-quick-tomorrow')).toBeTruthy();
  });

  it('keeps the quick target when another meal is picked', () => {
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    act(() =>
      ref.current?.present(addDays(getTodayDate(), -1), 'brunch-id', 'Brunch')
    );

    fireEvent.press(view.getByTestId('copy-meal-quick-today'));
    fireEvent.press(view.getByText('Breakfast'));
    expect(
      view.getByTestId('copy-meal-quick-today').props.accessibilityState
    ).toEqual({ selected: true });
  });

  it('copies a food to now in a meal picked after Now', () => {
    useMealTypesMock.mockReturnValue({
      mealTypes: defaultMealTypes,
      defaultMealTypeId: 'breakfast-id',
    });
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = addDays(getTodayDate(), -1);
    act(() =>
      ref.current?.present(sourceDate, 'breakfast-id', 'Breakfast', {
        foodName: 'Pepsi Max',
      })
    );

    fireEvent.press(view.getByTestId('copy-meal-quick-now'));
    fireEvent.press(view.getByText('Brunch'));
    expect(
      view.getByTestId('copy-meal-quick-now').props.accessibilityState
    ).toEqual({ selected: true });
    fireEvent.press(view.getByLabelText('Copy'));

    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: 'Breakfast',
          targetDate: getTodayDate(),
          targetMealType: 'Brunch',
        },
      ],
      {
        targetMealTypeId: 'brunch-id',
        quickTarget: 'now',
        time: expect.stringMatching(/^\d\d:\d\d$/),
      }
    );
  });

  it("copies several foods, keeping each food's meal by default", () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = getTodayDate();
    act(() => ref.current?.present(sourceDate, null, '', { count: 3 }));

    expect(view.getByText('Copy 3 foods')).toBeTruthy();
    expect(view.getByLabelText('Same meal').props.accessibilityState).toEqual({
      selected: true,
    });
    fireEvent.press(view.getByTestId('copy-meal-quick-tomorrow'));
    fireEvent.press(view.getByLabelText('Copy'));

    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: '',
          targetDate: addDays(sourceDate, 1),
          targetMealType: '',
        },
      ],
      { targetMealTypeId: null, quickTarget: 'tomorrow', time: null }
    );
  });

  it('copies a single food, allowing the same day and meal', () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = getTodayDate();
    act(() =>
      ref.current?.present(sourceDate, 'brunch-id', 'Brunch', {
        foodName: 'Flat white',
      })
    );

    expect(view.getByText('Copy food: Flat white')).toBeTruthy();
    fireEvent.press(view.getByLabelText('Copy'));

    expect(onCopy).toHaveBeenCalledWith(
      [
        {
          sourceDate,
          sourceMealType: 'Brunch',
          targetDate: sourceDate,
          targetMealType: 'Brunch',
        },
      ],
      { targetMealTypeId: 'brunch-id', quickTarget: null, time: null }
    );
  });

  it('copies a single food even when meal-type names are duplicated', () => {
    useMealTypesMock.mockReturnValue({
      mealTypes: ambiguousMealTypes,
      allMealTypes: ambiguousMealTypes,
    });
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'breakfast-id', 'Breakfast', {
        foodName: 'Toast',
      })
    );
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).toHaveBeenCalledWith(
      [expect.objectContaining({ targetMealType: 'Breakfast' })],
      { targetMealTypeId: 'breakfast-id', quickTarget: null, time: null }
    );
  });

  it('tells the caller a single food was copied to now', () => {
    useMealTypesMock.mockReturnValue({
      mealTypes: defaultMealTypes,
      defaultMealTypeId: 'brunch-id',
    });
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    act(() =>
      ref.current?.present(addDays(getTodayDate(), -1), 'brunch-id', 'Brunch', {
        foodName: 'Pepsi Max',
      })
    );
    fireEvent.press(view.getByTestId('copy-meal-quick-now'));
    fireEvent.press(view.getByLabelText('Copy'));
    expect(onCopy).toHaveBeenCalledWith(
      [expect.objectContaining({ targetDate: getTodayDate() })],
      {
        targetMealTypeId: 'brunch-id',
        quickTarget: 'now',
        time: expect.stringMatching(/^\d\d:\d\d$/),
      }
    );
  });

  it('copies to every selected day and leaves out the source slot', () => {
    const onCopy = jest.fn();
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={onCopy} />);
    const sourceDate = addDays(getTodayDate(), -2);
    const dayAfter = addDays(sourceDate, 1);
    const twoDaysAfter = addDays(sourceDate, 2);
    act(() => ref.current?.present(sourceDate, 'brunch-id', 'Brunch'));

    const picker = view.UNSAFE_getAllByType(DateTimePicker)[0];
    act(() =>
      picker.props.onChange({
        dates: [
          dayToPickerDate(twoDaysAfter),
          dayToPickerDate(sourceDate),
          dayToPickerDate(dayAfter),
        ],
      })
    );

    // The source day is still selected, but with the same meal it is skipped.
    fireEvent.press(view.getByLabelText('Copy to 2 days'));
    expect(onCopy).toHaveBeenCalledWith(
      [
        expect.objectContaining({ targetDate: dayAfter }),
        expect.objectContaining({ targetDate: twoDaysAfter }),
      ],
      { targetMealTypeId: 'brunch-id', quickTarget: null, time: null }
    );
  });

  it('keeps a single food to one day', () => {
    const ref = createRef<CopyMealSheetRef>();
    const view = render(<CopyMealSheet ref={ref} onCopy={jest.fn()} />);
    act(() =>
      ref.current?.present(getTodayDate(), 'brunch-id', 'Brunch', {
        foodName: 'Flat white',
      })
    );
    expect(view.UNSAFE_getAllByType(DateTimePicker)[0].props.mode).toBe(
      'single'
    );
    expect(
      view.queryByText('Tap more days to copy to each of them.')
    ).toBeNull();
  });
});
