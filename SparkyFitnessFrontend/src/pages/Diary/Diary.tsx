import { getMealTypeLabels } from '@/utils/mealTypeLabels';
import { YesterdayChoiceDialog } from './CopyYesterdayButton';
import { useCopyTime } from '@/hooks/Diary/useCopyTime';
import { useState, useEffect, useMemo } from 'react';
import { useOnChange } from '@/hooks/useOnChange';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useActiveUser } from '@/contexts/ActiveUserContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import DayNavigator from '@/components/DayNavigator';
import NutritionSummaryCard, { DayTotals } from './NutritionSummaryCard';
import DailyProgress from './DailyProgress';
import type { DiaryMacroGoal } from './DiaryMacroGoalBars';
import { getNetCarbsValue } from '@/utils/nutrientUtils';
import { compareDays } from '@workspace/shared';
import WaterIntake from './WaterIntake';
import CaffeineCard from './CaffeineCard';
import DayNoteCard from './DayNoteCard';
import BloodAlcoholCard from './BloodAlcoholCard';
import EnergyBalanceCard from './EnergyBalanceCard';
import RoutinesCard from './RoutinesCard';
import { useWebFeatures } from '@/hooks/Settings/useWebFeatures';
import { useRoutinesForDay } from '@/hooks/CheckIn/useRoutines';
import DailyScoresCard from './DailyScoresCard';
import WeightWidgetCard from './WeightWidgetCard';
import { hasVisibleScores } from './dailyScoresVisibility';
import { useDailyScores } from '@/hooks/Reports/useReports';
import ChallengeStandingsCard from './ChallengeStandingsCard';
import MealCard from './MealCard';
import DiaryTimeline from './DiaryTimeline';
import ExerciseCard from './ExerciseCard';
import DailyCompletenessBar from './DailyCompletenessBar';
import DiaryWidgetGrid, { type DiaryWidget } from './DiaryWidgetGrid';
import { mealWidgetKey, TIMELINE_WIDGET_KEY } from '@/utils/dashboardLayout';
import {
  readDiaryViewMode,
  writeDiaryViewMode,
  type DiaryViewMode,
} from '@/utils/diaryTimeline';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Activity,
  Clock,
  Flame,
  LayoutList,
  Salad,
  Droplet,
  Coffee,
  NotebookPen,
  Wine,
  Scale,
  UtensilsCrossed,
  Dumbbell,
  HeartPulse,
  Trophy,
  ListChecks,
} from 'lucide-react';
import { DailyHealthMetricsCard } from '@/components/Health/DailyHealthMetricsCard';
import { useDailyHealthMetrics } from '@/hooks/useGenericHealth';
import { selectDisplayableHealthMetrics } from '@/utils/dailyHealthMetrics';
import EditFoodEntryDialog from './EditFoodEntryDialog';
import FoodUnitSelector from '@/components/FoodUnitSelector';
import CopyFoodEntryDialog, {
  KEEP_SOURCE_MEAL,
  type CopyQuickTarget,
} from '@/pages/Diary/CopyFoodEntryDialog';
import ConvertToMealDialog from '@/pages/Diary/ConvertToMealDialog';
import ConfirmationDialog from '@/components/ui/ConfirmationDialog';
import DiarySelectionBar, {
  type DiarySelectionAction,
} from './DiarySelectionBar';
import AdjustPortionsDialog from './AdjustPortionsDialog';
import CopyToFamilyDialog from './CopyToFamilyDialog';
import { useDiarySelection } from '@/hooks/Diary/useDiarySelection';
import {
  useDiaryItemActions,
  type DiaryItem,
} from '@/hooks/Diary/useDiaryItemActions';
import { useFamilyCopyTargets } from '@/hooks/Diary/useFamilyCopyTargets';
import { Button } from '@/components/ui/button';
import EditMealFoodEntryDialog from './EditMealFoodEntryDialog';
import CopyFamilyEntryDialog from '@/pages/Diary/CopyFamilyEntryDialog';
import LogMealDialog from '@/pages/Diary/LogMealDialog';
import { debug, info, error } from '@/utils/logging';
import {
  calculateDayTotals,
  addSupplementTotals,
  getEntryNutrition,
  getMealData,
  getMealTotals,
} from '@/utils/nutritionCalculations';
import { toast } from '@/hooks/use-toast';
import type { Food, FoodVariant } from '@/types/food';
import type { Meal as MealType, FoodEntryMeal } from '@/types/meal';
import type { FoodEntry } from '@/types/food';
import type { PresetExercise } from '@/types/workout';

import { useCustomNutrients } from '@/hooks/Foods/useCustomNutrients';
import { useMealTypes } from '@/hooks/Diary/useMealTypes';
import {
  useCopyFoodEntriesMutation,
  useCopySingleFoodEntryMutation,
  useCreateFoodEntryMutation,
  useDeleteFoodEntryMealMutation,
  useDeleteFoodEntryMutation,
  useDiaryGoals,
  useFoodEntries,
  useFoodEntryMeals,
} from '@/hooks/Diary/useFoodEntries';
import {
  buildFoodEntryCopyPayload,
  challengeStateNow,
  prefillEntryTime,
  todayInZone,
  pickMealTypeForTime,
  toHourMinute,
  userHourMinute,
} from '@workspace/shared';
import { useDailySummary } from '@/hooks/Diary/useDailyProgress';
import {
  useChallenges,
  useChallengesAvailable,
} from '@/hooks/Challenges/useChallenges';
import { useNutrientGoalPreferences } from '@/hooks/Settings/useNutrientGoalPreferences';
import { getCalorieBudget } from '@/utils/calorieBudget';

/** The picked foods, without logged meals (for actions that take foods only). */
const selectedFoods = (items: DiaryItem[]): FoodEntry[] =>
  items.flatMap((item) => (item.kind === 'foodEntry' ? [item.entry] : []));

const selectionItemName = (item: DiaryItem) =>
  item.kind === 'foodEntry' ? (item.entry.food_name ?? '') : item.entry.name;

const Diary = () => {
  const { t } = useTranslation();
  const { activeUserId, isActingOnBehalf, hasWritePermission } =
    useActiveUser();
  const location = useLocation();
  const navigate = useNavigate();
  const { timezone, loggingLevel, energyUnit, convertEnergy, showNetCarbs } =
    usePreferences();
  const [editingEntry, setEditingEntry] = useState<FoodEntry | null>(null);
  const [editingFoodEntryMeal, setEditingFoodEntryMeal] =
    useState<FoodEntryMeal | null>(null); // State for editing logged meal entry
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedDate, setSelectedDate] = useState(
    searchParams.get('date') ?? todayInZone(timezone)
  );
  debug(loggingLevel, 'FoodDiary component rendered for date:', selectedDate);
  const [exercisesToLogFromPreset, setExercisesToLogFromPreset] = useState<
    PresetExercise[] | undefined
  >(undefined);

  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [isUnitSelectorOpen, setIsUnitSelectorOpen] = useState(false);
  const [isLogMealDialogOpen, setIsLogMealDialogOpen] = useState(false);
  const [selectedMealTemplate, setSelectedMealTemplate] =
    useState<MealType | null>(null);
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false);
  const [copySourceMealType, setCopySourceMealType] = useState<string>('');
  const [isConvertToMealDialogOpen, setIsConvertToMealDialogOpen] =
    useState(false);
  const [convertToMealSourceMealType, setConvertToMealSourceMealType] =
    useState<string>('');
  const [isCopyFamilyDialogOpen, setIsCopyFamilyDialogOpen] = useState(false);
  const [copyFamilySourceMealType, setCopyFamilySourceMealType] =
    useState<string>('');

  const [selectedMealType, setSelectedMealType] = useState<string>('');
  const [selectedMealTypeId, setSelectedMealTypeId] = useState<string>('');
  const [openFoodSearchForMealType, setOpenFoodSearchForMealType] = useState<
    string | null
  >(null);
  const [toolbarContainer, setToolbarContainer] =
    useState<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<DiaryViewMode>(readDiaryViewMode);
  // Time picked from the timeline (a slot or "now"), prefilled into the
  // add dialogs in place of the meal type's default time.
  const [timelineAddTime, setTimelineAddTime] = useState<string>('');

  const handleViewModeChange = (mode: string) => {
    const next: DiaryViewMode = mode === 'timeline' ? 'timeline' : 'meals';
    setViewMode(next);
    writeDiaryViewMode(next);
  };

  const currentUserId = activeUserId;
  // A toast can outlive the meal card for the day that was copied.
  const [editingCopyFor, setEditingCopyFor] = useState<string | null>(null);
  const copyTimeChoice = useCopyTime(activeUserId);
  const dateCopyChoice = useCopyTime(activeUserId, 'date');
  const { data: customNutrients, isLoading: customNutrientsLoading } =
    useCustomNutrients();
  const { data: availableMealTypes, isLoading: mealTypesLoading } =
    useMealTypes();
  const { data: goals, isLoading: goalsLoading } = useDiaryGoals(selectedDate);
  const { data: healthMetricsData, isLoading: loadingHealthMetrics } =
    useDailyHealthMetrics(selectedDate);
  const { data: summaryData, isLoading: summaryLoading } =
    useDailySummary(selectedDate);
  const { data: goalTypePreferences } = useNutrientGoalPreferences();
  const calorieGoalPreference = goalTypePreferences?.['calories'];
  const { data: fetchedFoodEntries, isLoading: foodEntriesLoading } =
    useFoodEntries(selectedDate);
  const { data: foodEntryMeals, isLoading: foodEntryMealsLoading } =
    useFoodEntryMeals(selectedDate);

  const effectiveGoals = goals
    ? summaryData?.adjustedGoals
      ? {
          ...goals,
          calories: summaryData.adjustedGoals.calories,
          protein: summaryData.adjustedGoals.protein,
          carbs: summaryData.adjustedGoals.carbs,
          fat: summaryData.adjustedGoals.fat,
        }
      : goals
    : undefined;

  const loading =
    customNutrientsLoading ||
    mealTypesLoading ||
    goalsLoading ||
    summaryLoading ||
    foodEntriesLoading ||
    foodEntryMealsLoading;

  const { mutateAsync: createFoodEntry } = useCreateFoodEntryMutation();
  const { mutateAsync: removeFoodEntry } = useDeleteFoodEntryMutation();
  const {
    mutate: copyFoodEntries,
    dialog: retryDialog,
    isPending: copying,
  } = useCopyFoodEntriesMutation();
  const { mutate: copySingleFoodEntry } = useCopySingleFoodEntryMutation();
  const [copyingEntry, setCopyingEntry] = useState<FoodEntry | null>(null);
  // An action on the rows picked in select mode, while its dialog is open.
  const [selectionAction, setSelectionAction] = useState<{
    kind: DiarySelectionAction;
    items: DiaryItem[];
  } | null>(null);
  const { mutateAsync: deleteFoodEntryMeal } = useDeleteFoodEntryMealMutation();

  const foodEntries = fetchedFoodEntries
    ? fetchedFoodEntries.filter((entry) => !entry.food_entry_meal_id)
    : [];
  const selection = useDiarySelection(
    selectedDate,
    foodEntries,
    foodEntryMeals ?? []
  );
  const itemActions = useDiaryItemActions({
    userId: currentUserId ?? undefined,
    ownMealTypeId: (item) => ownMealTypeId(item) ?? undefined,
  });
  const familyTargets = useFamilyCopyTargets();
  const openSelectionAction = (kind: DiarySelectionAction) => {
    const items = selection.items;
    if (items.length === 0) return;
    setSelectionAction({ kind, items });
  };

  // Logged supplement doses contribute to the day's intake, so the nutrition summary has
  // to account for them or it disagrees with the calorie ring above it, which already does.
  const dayTotals = addSupplementTotals(
    calculateDayTotals(foodEntries, foodEntryMeals),
    summaryData?.supplementTotals
  );

  // Protein / carbs / fat against their goals for the glanceable bars in the
  // Daily Energy Goal card; the Dashboard keeps the detailed view.
  const macroGoals: DiaryMacroGoal[] | undefined = effectiveGoals
    ? [
        {
          key: 'protein',
          label: t('nutrition.protein', 'Protein'),
          consumed: dayTotals.protein ?? 0,
          goal: effectiveGoals.protein ?? 0,
        },
        {
          key: 'carbs',
          label: showNetCarbs
            ? t('nutrition.netCarbs', 'Net Carbs')
            : t('nutrition.carbs', 'Carbs'),
          consumed: showNetCarbs
            ? getNetCarbsValue(
                dayTotals.carbs ?? 0,
                dayTotals.dietary_fiber ?? 0
              )
            : (dayTotals.carbs ?? 0),
          goal: effectiveGoals.carbs ?? 0,
        },
        {
          key: 'fat',
          label: t('nutrition.fat', 'Fat'),
          consumed: dayTotals.fat ?? 0,
          goal: effectiveGoals.fat ?? 0,
        },
      ]
    : undefined;
  const dayIsOver = compareDays(selectedDate, todayInZone(timezone)) < 0;

  // Handle navigation for opening food search dialog
  const requestedMealType =
    (location.state as { openFoodSearchForMeal?: string } | null)
      ?.openFoodSearchForMeal &&
    availableMealTypes &&
    availableMealTypes.length > 0
      ? (location.state as { openFoodSearchForMeal: string })
          .openFoodSearchForMeal
      : null;

  // Set which meal dialog should open. The request names a meal card, so show
  // the meal cards for it (without changing the saved preference).
  useOnChange([requestedMealType], () => {
    if (!requestedMealType) return;
    setViewMode('meals');
    setOpenFoodSearchForMealType(requestedMealType);
  });

  useEffect(() => {
    debug(loggingLevel, '[Diary] Location state:', location.state);
    if (requestedMealType) {
      info(
        loggingLevel,
        `Diary: Opening food search for meal type: ${requestedMealType}`
      );
      debug(
        loggingLevel,
        `[Diary] Setting openFoodSearchForMealType to: ${requestedMealType}`
      );

      // Clear the navigation state for next render
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [
    location.state,
    requestedMealType,
    loggingLevel,
    navigate,
    location.pathname,
  ]);

  const handleCopyClick = (mealType: string) => {
    setCopySourceMealType(mealType);
    setIsCopyDialogOpen(true);
    debug(loggingLevel, 'Opening copy dialog for meal type:', mealType);
  };

  const handleCopySingleFood = (
    targetDate: string,
    targetMealType: string,
    _quickTarget: CopyQuickTarget | null,
    time: string | null
  ) => {
    const entry = copyingEntry;
    const mealType = availableMealTypes?.find((mt) => mt.id === targetMealType);
    if (!entry || !mealType || !currentUserId) return;
    copySingleFoodEntry({
      ...buildFoodEntryCopyPayload(
        entry,
        targetDate,
        mealType.id,
        time ?? undefined
      ),
      // Copy into the diary being viewed, like adding a food does.
      user_id: currentUserId,
    });
  };

  const mealTypeIdByName = (name: string) =>
    availableMealTypes?.find(
      (mt) => mt.name.toLowerCase() === name.toLowerCase()
    )?.id;
  // The meal type a row was logged in: its id, else the meal type with the
  // same name (rows from before meal-type ids carry only the name).
  const ownMealTypeId = (item: DiaryItem) =>
    item.entry.meal_type_id ?? mealTypeIdByName(item.entry.meal_type);

  const handleCopyOrMoveSelected = (
    targetDate: string,
    targetMealTypeId: string,
    _quickTarget: CopyQuickTarget | null,
    time: string | null
  ) => {
    if (!selectionAction) return;
    const { kind, items } = selectionAction;
    const target = {
      date: targetDate,
      time,
      // "Same meal" keeps each row in the meal it was logged in.
      mealTypeIdFor: (item: DiaryItem) =>
        targetMealTypeId === KEEP_SOURCE_MEAL
          ? ownMealTypeId(item)
          : targetMealTypeId,
    };
    const done = () => selection.endFor(items);
    if (kind === 'move') itemActions.move(items, target, done);
    else itemActions.copy(items, target, done);
  };

  const handleCopyFamilyClick = (mealType: string) => {
    setCopyFamilySourceMealType(mealType);
    setIsCopyFamilyDialogOpen(true);
    debug(loggingLevel, 'Opening family copy dialog for meal type:', mealType);
  };

  const handleCopyFoodEntries = (
    targetDate: string,
    targetMealType: string
  ) => {
    copyFoodEntries(
      {
        sourceDate: selectedDate,
        sourceMealType: copySourceMealType,
        ...(dateCopyChoice.enabled && { useCurrentTime: true }),
        targetDate,
        targetMealType,
      },
      {
        onSuccess: (result) => {
          if (result) setIsCopyDialogOpen(false);
        },
      }
    );
  };

  const handleFoodSelect = async (item: Food | MealType, mealType: string) => {
    const typeObj = availableMealTypes?.find(
      (t) => t.name.toLowerCase() === mealType.toLowerCase()
    );
    const typeId = typeObj?.id || '';

    if ('is_custom' in item) {
      // It's a Food
      debug(loggingLevel, 'Handling food select:', { food: item, mealType });
      setSelectedFood(item as Food);
      setSelectedMealType(mealType); // Name
      setSelectedMealTypeId(typeId); // UUID
      setIsUnitSelectorOpen(true);
    } else {
      // It's a Meal Template (not FoodEntryMeal)
      debug(loggingLevel, 'Handling meal template select:', {
        meal: item,
        mealType,
      });
      const mealTemplate = item as MealType; // cast as Meal (MealType in grep was likely alias or similar, strictly Meal interface is better)
      setSelectedMealTemplate(mealTemplate);
      setSelectedMealType(mealType);
      setIsLogMealDialogOpen(true);
    }
  };

  // Adding from the timeline: the meal type follows the chosen time, and the
  // unit dialog lets the user change either before saving.
  const handleTimelineFoodSelect = (
    item: Food | MealType,
    time: string | null
  ) => {
    const slot = toHourMinute(time);
    const reference = slot
      ? { hour: Number(slot.slice(0, 2)), minute: Number(slot.slice(3, 5)) }
      : userHourMinute(timezone);
    const mealType = pickMealTypeForTime(visibleMealTypes, reference);
    if (!mealType) return;
    setTimelineAddTime(
      slot ??
        prefillEntryTime({
          defaultTime: mealType.default_time,
          isToday: selectedDate === todayInZone(timezone),
          tz: timezone,
        })
    );
    handleFoodSelect(item, mealType.name);
  };

  const handleFoodUnitSelect = async (
    food: Food,
    quantity: number,
    unit: string,
    selectedVariant: FoodVariant,
    entryTime?: string | null,
    mealTypeName?: string | null,
    notes?: string | null,
    cookedQuantity?: number | null
  ) => {
    if (!currentUserId) {
      return;
    }
    debug(loggingLevel, 'Handling food unit select:', {
      food,
      quantity,
      unit,
      selectedVariant,
      entryTime,
    });
    // Only the timeline shows a meal type picker in the unit dialog.
    const pickedMealType = mealTypeName
      ? availableMealTypes?.find(
          (type) => type.name.toLowerCase() === mealTypeName.toLowerCase()
        )
      : undefined;
    try {
      await createFoodEntry({
        user_id: currentUserId,
        food_id: food.id,
        meal_type: pickedMealType?.name ?? selectedMealType,
        meal_type_id: pickedMealType?.id ?? selectedMealTypeId,
        quantity: quantity,
        unit: unit,
        variant_id: selectedVariant.id,
        entry_date: selectedDate,
        entry_time: entryTime || null,
        notes: notes || null,
        cooked_quantity: cookedQuantity ?? null,
      });
      info(loggingLevel, 'Food entry added successfully.');
    } catch (err) {
      error(loggingLevel, 'Error adding food entry:', err);
    }
  };

  const handleRemoveEntry = async (
    itemId: string,
    itemType: 'foodEntry' | 'foodEntryMeal'
  ) => {
    debug(loggingLevel, 'Handling remove entry:', { itemId, itemType });
    try {
      if (itemType === 'foodEntryMeal') {
        await deleteFoodEntryMeal(itemId); // userId is handled by backend RLS
        info(loggingLevel, `Food entry meal ${itemId} removed successfully.`);
      } else {
        await removeFoodEntry(itemId);
        info(loggingLevel, `Food entry ${itemId} removed successfully.`);
      }
    } catch (err) {
      error(loggingLevel, 'Error removing food entry:', err);
    }
  };

  const handleEditEntry = (entry: FoodEntry | FoodEntryMeal) => {
    debug(loggingLevel, 'handleEditEntry called with entry:', entry);
    if (!currentUserId) {
      error(
        loggingLevel,
        'currentUserId is undefined when trying to edit entry.'
      );
      toast({
        title: t('foodDiary.error', 'Error'),
        description: t(
          'foodDiary.userNotFound',
          'User not found, cannot edit entry.'
        ),
        variant: 'destructive',
      });
      return;
    }

    if ((entry as FoodEntryMeal).foods !== undefined) {
      // It's a FoodEntryMeal based on 'foods' property
      setEditingFoodEntryMeal(entry as FoodEntryMeal);
      setEditingEntry(null);
    } else {
      // It's a FoodEntry (standalone or part of a meal)
      setEditingEntry(entry as FoodEntry);
      setEditingFoodEntryMeal(null);
    }
  };

  const handleConvertToMealClick = (mealType: string) => {
    setConvertToMealSourceMealType(mealType);
    setIsConvertToMealDialogOpen(true);
    debug(
      loggingLevel,
      'Opening Convert to Meal dialog for meal type:',
      mealType
    );
  };

  // Not wrapped in useMemo: the React Compiler memoizes it, and a manual memo
  // here is one it cannot preserve.
  const visibleMealTypes = (availableMealTypes ?? []).filter(
    (meal) => meal.is_visible
  );

  // Some Garmin sync fields (e.g. lactate_threshold, fitness_age) can create a
  // daily_health_metrics row for a date even when none of the metrics this
  // card actually displays came back populated (no real wearable, FIT-only
  // import, etc.). Only show the widget when there's something real to show,
  // rather than an empty shell.
  //
  // daily_health_metrics holds one row per provider per day and the API orders
  // only by entry_date, so for a multi-provider user the first row is arbitrary
  // and is often an empty shell from a provider that synced something else that
  // day. Pick the row that actually has data instead of index 0. The card is
  // single-provider by design -- it badges metrics.source_provider -- so this
  // selects one row rather than merging several, which would mislabel the badge.
  const todaysHealthMetrics = selectDisplayableHealthMetrics(healthMetricsData);
  // The card is left out of the grid when none of the three scores has data
  // (the card shares this query, so it costs no extra request).
  const { data: dailyScoresData } = useDailyScores(selectedDate, activeUserId);
  const showDailyScores = hasVisibleScores(dailyScoresData);

  // Challenge standings: owner-only, and only read while the admin switch is on.
  const { available: challengesAvailable } = useChallengesAvailable();
  const { data: challengeList } = useChallenges(challengesAvailable);
  const { isShown } = useWebFeatures();
  const routinesEnabled = isShown('routines');
  const { data: routinesData } = useRoutinesForDay(
    selectedDate,
    routinesEnabled
  );
  const hasRoutines =
    routinesEnabled && (routinesData?.routines.length ?? 0) > 0;
  const myChallenges = useMemo(
    () =>
      challengesAvailable
        ? (challengeList ?? []).filter((c) => challengeStateNow(c) !== 'ended')
        : [],
    [challengesAvailable, challengeList]
  );

  // Build the ordered widget registry: energy, nutrition, water, one card per
  // visible meal type, then exercise. Keys match buildWidgetKeys() so the saved
  // grid layout reconciles cleanly against the user's current meal types.
  const widgets: DiaryWidget[] = useMemo(() => {
    if (!effectiveGoals) return [];
    const list: DiaryWidget[] = [
      {
        key: 'energy',
        title: t('diary.dailyEnergyGoal', 'Daily Energy Goal'),
        icon: Flame,
        render: () => (
          <DailyProgress
            selectedDate={selectedDate}
            macroGoals={macroGoals}
            dayIsOver={dayIsOver}
          />
        ),
      },
      {
        key: 'nutrition',
        title: t('diary.nutritionSummary', 'Nutrition Summary'),
        icon: Salad,
        render: () => (
          <NutritionSummaryCard
            selectedDate={selectedDate}
            dayTotals={dayTotals as unknown as DayTotals}
            goals={effectiveGoals}
            foodEntries={foodEntries}
            calorieBudget={
              summaryData?.calorieBalance
                ? getCalorieBudget(
                    summaryData.calorieBalance,
                    calorieGoalPreference
                  )
                : undefined
            }
            energyUnit={energyUnit}
            convertEnergy={convertEnergy}
            customNutrients={customNutrients}
            exerciseMacroAdded={summaryData?.exerciseMacroAdded}
          />
        ),
      },
      {
        key: 'water',
        title: t('diary.waterIntake', 'Water Intake'),
        icon: Droplet,
        render: () => <WaterIntake selectedDate={selectedDate} />,
      },
    ];

    if (todaysHealthMetrics) {
      list.push({
        key: 'healthMetrics',
        title: t(
          'diary.wearableHealthSummary',
          'Daily Wearable Health Summary'
        ),
        icon: HeartPulse,
        render: () => (
          <DailyHealthMetricsCard
            metrics={todaysHealthMetrics}
            isLoading={loadingHealthMetrics}
          />
        ),
      });
    }

    if (showDailyScores) {
      list.push({
        key: 'dailyScores',
        title: t('dailyScores.title', 'Daily scores'),
        icon: Activity,
        // The three cards carry their own frames, and sit apart from the meal
        // timeline, so no frame and no rail.
        seamless: true,
        rail: false,
        render: () => (
          <DailyScoresCard date={selectedDate} userId={activeUserId} />
        ),
      });
    }

    list.push({
      key: 'energyBalance',
      title: t('diary.energyBalance.title', 'Expenditure & Balance'),
      icon: Scale,
      render: () => <EnergyBalanceCard date={selectedDate} />,
    });

    if (viewMode === 'timeline') {
      list.push({
        key: TIMELINE_WIDGET_KEY,
        title: t('diary.timeline.title', 'Timeline'),
        icon: Clock,
        render: () => (
          <DiaryTimeline
            selectedDate={selectedDate}
            foodEntries={foodEntries}
            foodEntryMeals={foodEntryMeals ?? []}
            mealTypes={visibleMealTypes}
            onFoodSelect={handleTimelineFoodSelect}
            onEditEntry={handleEditEntry}
            onRemoveEntry={handleRemoveEntry}
            getEntryNutrition={getEntryNutrition}
            selection={selection}
          />
        ),
      });
    }

    const labels = getMealTypeLabels(visibleMealTypes, t);
    for (const mealTypeObj of viewMode === 'timeline' ? [] : visibleMealTypes) {
      const name = labels.get(mealTypeObj.id) ?? mealTypeObj.name;
      const meal = getMealData(
        mealTypeObj,
        availableMealTypes ?? [],
        foodEntries,
        foodEntryMeals ?? [],
        effectiveGoals
      );
      list.push({
        key: mealWidgetKey(mealTypeObj.id),
        title: name,
        icon: UtensilsCrossed,
        seamless: true,
        render: () => (
          <MealCard
            copyTimeChoice={copyTimeChoice}
            onEditCopyPreference={() => setEditingCopyFor(activeUserId)}
            meal={{
              ...meal,
              name,
              selectedDate,
              defaultTime: mealTypeObj.default_time ?? null,
            }}
            totals={getMealTotals(meal.entries)}
            onFoodSelect={handleFoodSelect}
            onEditEntry={handleEditEntry}
            selectedDate={selectedDate}
            onRemoveEntry={(itemId, itemType) =>
              handleRemoveEntry(itemId, itemType)
            }
            getEntryNutrition={getEntryNutrition}
            onCopyClick={handleCopyClick}
            onCopyEntry={(entry) =>
              setCopyingEntry({ ...entry, meal_type_id: meal.typeId })
            }
            onCopyFamilyClick={handleCopyFamilyClick}
            onConvertToMealClick={handleConvertToMealClick}
            energyUnit={energyUnit}
            convertEnergy={convertEnergy}
            customNutrients={customNutrients}
            shouldOpenFoodSearch={
              openFoodSearchForMealType?.toLowerCase() ===
              mealTypeObj.name.toLowerCase()
            }
            onFoodSearchClose={() => setOpenFoodSearchForMealType(null)}
            selection={selection}
          />
        ),
      });
    }

    list.push({
      key: 'dayNote',
      title: t('diary.dayNote.title', 'Day Note'),
      icon: NotebookPen,
      render: () => (
        <DayNoteCard
          key={`${activeUserId ?? 'current'}:${selectedDate}`}
          date={selectedDate}
          userId={activeUserId ?? undefined}
          readOnly={!hasWritePermission('diary')}
        />
      ),
    });

    list.push({
      key: 'exercise',
      title: t('diary.exercise', 'Exercise'),
      icon: Dumbbell,
      render: () => (
        <ExerciseCard
          selectedDate={selectedDate}
          initialExercisesToLog={exercisesToLogFromPreset}
          onExercisesLogged={() => setExercisesToLogFromPreset(undefined)}
        />
      ),
    });

    // Owner only: the body data is the owner's own.
    if (!isActingOnBehalf) {
      list.push({
        key: 'weight',
        title: t('diary.weight.title', 'Weight'),
        icon: Scale,
        render: () => <WeightWidgetCard />,
      });
    }

    // Only for someone in a challenge, on their own account, while the admin
    // switch is on; everyone else never sees an empty tile for it.
    if (myChallenges.length > 0) {
      list.push({
        key: 'challenges',
        title: t('challenges.widget.title', 'Challenge standings'),
        icon: Trophy,
        render: () => <ChallengeStandingsCard challenges={myChallenges} />,
      });
    }

    // Only while the Routines feature is on and the person has routines.
    if (hasRoutines) {
      list.push({
        key: 'routines',
        title: t('routines.title', 'Routines'),
        icon: ListChecks,
        render: () => <RoutinesCard date={selectedDate} />,
      });
    }

    // Last in the registry to match its default tile, which sits below
    // exercise; the grid positions by layout, but keeping the two in the same
    // order stops the next reader wondering which one is authoritative.
    list.push({
      key: 'caffeine',
      title: t('diary.caffeine.title', 'Caffeine Kinetics'),
      icon: Coffee,
      render: () => <CaffeineCard date={selectedDate} userId={activeUserId} />,
    });

    // Owner only: the estimate needs the person's own body data, and the
    // server refuses it to a delegate.
    if (!isActingOnBehalf) {
      list.push({
        key: 'bloodAlcohol',
        title: t('diary.bloodAlcohol.title', 'Estimated Blood Alcohol'),
        icon: Wine,
        render: () => <BloodAlcoholCard date={selectedDate} />,
      });
    }

    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    effectiveGoals,
    summaryData?.calorieBalance,
    calorieGoalPreference,
    visibleMealTypes,
    availableMealTypes,
    activeUserId,
    copyTimeChoice,
    selectedDate,
    dayTotals,
    foodEntries,
    foodEntryMeals,
    energyUnit,
    customNutrients,
    exercisesToLogFromPreset,
    openFoodSearchForMealType,
    todaysHealthMetrics,
    loadingHealthMetrics,
    isActingOnBehalf,
    hasWritePermission,
    viewMode,
    macroGoals,
    dayIsOver,
    myChallenges,
    showDailyScores,
    hasRoutines,
    t,
  ]);

  if (loading) return <div>{t('common.loading', 'Loading...')}</div>;
  return (
    <div className="space-y-6">
      {editingCopyFor && editingCopyFor === activeUserId && (
        <YesterdayChoiceDialog
          choice={copyTimeChoice}
          onClose={() => setEditingCopyFor(null)}
        />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b">
        <div className="flex items-center gap-2">
          <Tabs value={viewMode} onValueChange={handleViewModeChange}>
            <TabsList aria-label={t('diary.view.label', 'Diary view')}>
              <TabsTrigger value="meals" className="gap-1.5">
                <LayoutList className="h-4 w-4" />
                {t('diary.view.meals', 'Meals')}
              </TabsTrigger>
              <TabsTrigger value="timeline" className="gap-1.5">
                <Clock className="h-4 w-4" />
                {t('diary.view.timeline', 'Timeline')}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {hasWritePermission('diary') &&
            (foodEntries.length > 0 || (foodEntryMeals?.length ?? 0) > 0) && (
              <Button
                size="sm"
                variant={selection.selecting ? 'default' : 'outline'}
                aria-pressed={selection.selecting}
                onClick={selection.selecting ? selection.end : selection.start}
              >
                <ListChecks className="mr-1 h-4 w-4" />
                {selection.selecting
                  ? t('diary.selection.done', 'Done')
                  : t('diary.selection.select', 'Select')}
              </Button>
            )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
          <div
            ref={setToolbarContainer}
            className="flex min-w-0 flex-wrap items-center gap-2"
          />
          <DayNavigator
            selectedDate={selectedDate}
            onDateChange={(dateString) => {
              setSelectedDate(dateString);
              setSearchParams({ date: dateString });
            }}
            className="grid-cols-none flex mb-0 items-center gap-2"
          />
        </div>
      </div>

      <DailyCompletenessBar date={selectedDate} />

      {effectiveGoals && (
        <DiaryWidgetGrid
          widgets={widgets}
          toolbarContainer={toolbarContainer}
          viewMode={viewMode}
        />
      )}

      {/* Food Unit Selector Dialog */}
      {selectedFood && (
        <FoodUnitSelector
          food={selectedFood}
          open={isUnitSelectorOpen}
          onOpenChange={setIsUnitSelectorOpen}
          onSelect={handleFoodUnitSelect}
          showUnitSelector={true}
          showTimeInput={true}
          showMealTypeSelect={viewMode === 'timeline'}
          availableMealTypes={visibleMealTypes}
          showCookedWeight={true}
          mealName={
            selectedMealType
              ? t(`common.${selectedMealType}`, selectedMealType)
              : undefined
          }
          defaultMealTime={
            availableMealTypes?.find(
              (t) => t.name.toLowerCase() === selectedMealType.toLowerCase()
            )?.default_time
          }
          initialTime={
            viewMode === 'timeline'
              ? timelineAddTime
              : prefillEntryTime({
                  defaultTime: availableMealTypes?.find(
                    (t) =>
                      t.name.toLowerCase() === selectedMealType.toLowerCase()
                  )?.default_time,
                  isToday: selectedDate === todayInZone(timezone),
                  tz: timezone,
                })
          }
        />
      )}

      {/* Edit Food Entry Dialog */}
      {editingEntry && (
        <EditFoodEntryDialog
          entry={editingEntry}
          open={true}
          onOpenChange={(open) => !open && setEditingEntry(null)}
          availableMealTypes={availableMealTypes ?? []}
        />
      )}

      {retryDialog}
      {isCopyDialogOpen && (
        <CopyFoodEntryDialog
          key={isCopyDialogOpen ? 'open' : 'closed'}
          isOpen={isCopyDialogOpen}
          onClose={() => setIsCopyDialogOpen(false)}
          onCopy={handleCopyFoodEntries}
          copyTimeChoice={dateCopyChoice}
          shortcut={copyTimeChoice}
          sourceDate={selectedDate}
          sourceMealTypeId={copySourceMealType}
          isPending={copying}
        />
      )}

      {copyingEntry && (
        <CopyFoodEntryDialog
          isOpen={true}
          onClose={() => setCopyingEntry(null)}
          onCopy={handleCopySingleFood}
          sourceMealTypeId={
            copyingEntry.meal_type_id ??
            mealTypeIdByName(copyingEntry.meal_type) ??
            ''
          }
          foodName={copyingEntry.food_name ?? ''}
          timeChoice={{
            originalTime: copyingEntry.entry_time ?? null,
            count: 1,
          }}
        />
      )}

      {(selectionAction?.kind === 'copy' ||
        selectionAction?.kind === 'move') && (
        <CopyFoodEntryDialog
          isOpen={true}
          onClose={() => setSelectionAction(null)}
          onCopy={handleCopyOrMoveSelected}
          mode={selectionAction.kind}
          // A move starts on the day shown, so it never lands on today unseen.
          {...(selectionAction.kind === 'move'
            ? { initialDate: selectedDate }
            : {})}
          timeChoice={{
            originalTime:
              selectionAction.items.length === 1
                ? (selectionAction.items[0]!.entry.entry_time ?? null)
                : null,
            count: selectionAction.items.length,
          }}
          sourceMealTypeId={
            selectionAction.items.length === 1
              ? (ownMealTypeId(selectionAction.items[0]!) ?? '')
              : KEEP_SOURCE_MEAL
          }
          keepMealOption={selectionAction.items.length > 1}
          foodName={
            selectionAction.items.length === 1
              ? selectionItemName(selectionAction.items[0]!)
              : t('diary.selection.itemCount', '{{count}} items', {
                  count: selectionAction.items.length,
                })
          }
        />
      )}

      {/* Edit Meal Food Entry Dialog */}
      {editingFoodEntryMeal && (
        <EditMealFoodEntryDialog
          foodEntry={editingFoodEntryMeal}
          open={true}
          onOpenChange={(open) => !open && setEditingFoodEntryMeal(null)}
        />
      )}

      <LogMealDialog
        mealTemplate={selectedMealTemplate}
        open={isLogMealDialogOpen}
        onOpenChange={setIsLogMealDialogOpen}
        date={selectedDate}
        mealType={selectedMealType}
        initialEntryTime={
          viewMode === 'timeline'
            ? timelineAddTime
            : prefillEntryTime({
                defaultTime: availableMealTypes?.find(
                  (t) => t.name.toLowerCase() === selectedMealType.toLowerCase()
                )?.default_time,
                isToday: selectedDate === todayInZone(timezone),
                tz: timezone,
              })
        }
      />

      {/* Convert to Meal Dialog */}
      {isConvertToMealDialogOpen && (
        <ConvertToMealDialog
          isOpen={isConvertToMealDialogOpen}
          onClose={() => setIsConvertToMealDialogOpen(false)}
          selectedDate={selectedDate}
          mealType={convertToMealSourceMealType}
        />
      )}

      {selectionAction?.kind === 'meal' && (
        <ConvertToMealDialog
          isOpen={true}
          onClose={() => setSelectionAction(null)}
          selectedDate={selectedDate}
          mealType=""
          entries={selectedFoods(selectionAction.items)}
          onCreated={() => selection.endFor(selectionAction.items)}
        />
      )}

      {selectionAction?.kind === 'family' && (
        <CopyToFamilyDialog
          sourceDate={selectedDate}
          entries={selectedFoods(selectionAction.items)}
          onClose={() => setSelectionAction(null)}
          onCopied={() => selection.endFor(selectionAction.items)}
        />
      )}

      {selectionAction?.kind === 'portions' && (
        <AdjustPortionsDialog
          count={selectionAction.items.length}
          onClose={() => setSelectionAction(null)}
          onApply={(factor) =>
            itemActions.scale(selectionAction.items, factor, () =>
              selection.endFor(selectionAction.items)
            )
          }
        />
      )}

      {selectionAction?.kind === 'delete' && (
        <ConfirmationDialog
          open={true}
          onOpenChange={(open) => !open && setSelectionAction(null)}
          variant="destructive"
          title={t('diary.selection.deleteTitle', 'Delete {{count}} items?', {
            count: selectionAction.items.length,
          })}
          description={t(
            'diary.selection.deleteDescription',
            'They are removed from this day. You can undo it from the message that follows. Your food library is not changed.'
          )}
          confirmLabel={t('common.delete', 'Delete')}
          onConfirm={() => {
            const { items } = selectionAction;
            itemActions.remove(items, () => selection.endFor(items));
            setSelectionAction(null);
          }}
        />
      )}

      <DiarySelectionBar
        selection={selection}
        onAction={openSelectionAction}
        // The copy is sent as the signed-in person, so not while acting for
        // someone else.
        showFamily={!isActingOnBehalf && familyTargets.length > 0}
        busy={itemActions.isPending}
      />

      {/* Copy Family Entry Dialog */}
      {isCopyFamilyDialogOpen && (
        <CopyFamilyEntryDialog
          isOpen={isCopyFamilyDialogOpen}
          onClose={() => setIsCopyFamilyDialogOpen(false)}
          sourceMealType={copyFamilySourceMealType}
          currentDate={selectedDate}
        />
      )}
      {/* Room under the last rows, so the floating bar never covers them. */}
      {selection.selecting && <div className="h-36" aria-hidden />}
    </div>
  );
};

export default Diary;
