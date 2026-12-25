import { CopyTimeToggle, type CopyTimeChoice } from './CopyTimeToggle';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { CalendarIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import {
  addDays as addCalendarDays,
  clockInZone,
  dayToPickerDate,
  localDateToDay,
  pickMealTypeForTime,
  todayInZone,
  userHourMinute,
} from '@workspace/shared';
import { MealTypeButtons } from '@/components/MealTypeButtons';
import { TimeInput } from '@/components/ui/TimeInput';
import { formatTimeOfDayString } from '@/utils/timeFormatters';
import { Label } from '@/components/ui/label';
import { usePreferences } from '@/contexts/PreferencesContext';
import { debug, info } from '@/utils/logging';
import { useMealTypes } from '@/hooks/Diary/useMealTypes';
import { getMealTypeLabels } from '@/utils/mealTypeLabels';

export type CopyQuickTarget = 'now' | 'today' | 'tomorrow';

/** Meal-type choice that keeps each copied food in the meal it came from. */
export const KEEP_SOURCE_MEAL = '__keep_source_meal__';

// An untouched dialog follows today. Clearing the calendar instead leaves
// the destination empty until the user chooses a day.
type CopyTarget =
  { shortcut: CopyQuickTarget | null } | { day: string | undefined };

type CopyFoodEntryDialogProps = {
  copyTimeChoice?: CopyTimeChoice;
  shortcut?: CopyTimeChoice;
  isOpen: boolean;
  onClose: () => void;
  /**
   * `quickTarget` is the quick choice behind the date, if one was used.
   * `time` is the 'HH:MM' picked for every item, or null to keep each item's
   * own time (always null without `timeChoice` unless `quickTarget === 'now'`).
   */
  onCopy: (
    targetDate: string,
    targetMealTypeId: string,
    quickTarget: CopyQuickTarget | null,
    time: string | null
  ) => void;
  sourceDate?: string;
  isPending?: boolean;
  /** Offer "Same meal" (`KEEP_SOURCE_MEAL`) for several picked foods. */
  keepMealOption?: boolean;
  /**
   * Offer a time for foods: keep their own (the default) or set one. For a
   * single food `originalTime` is its time; for several it is null.
   */
  timeChoice?: { originalTime: string | null; count: number };
  /** Move the foods instead of copying them. */
  mode?: 'copy' | 'move';
  /** The day picked at first ('YYYY-MM-DD'); today when not given. */
  initialDate?: string;
} & (
  | { wholeDay: true; sourceMealTypeId?: never; foodName?: never }
  | { wholeDay?: false; sourceMealTypeId: string; foodName?: string }
);

const CopyFoodEntryDialog = ({
  copyTimeChoice,
  shortcut,
  isOpen,
  onClose,
  onCopy,
  sourceDate,
  isPending,
  sourceMealTypeId = '',
  wholeDay: isAllDayCopy = false,
  foodName,
  keepMealOption = false,
  timeChoice,
  mode = 'copy',
  initialDate,
}: CopyFoodEntryDialogProps) => {
  const { t } = useTranslation();
  const { loggingLevel, timezone, timeFormat } = usePreferences();
  const isMove = mode === 'move';
  // null keeps each food's own time; 'HH:MM' logs every food at that time.
  const [customTime, setCustomTime] = useState<string | null>(null);
  const [target, setTarget] = useState<CopyTarget>(() =>
    initialDate ? { day: initialDate } : { shortcut: null }
  );
  const quickTarget = 'shortcut' in target ? target.shortcut : null;
  const [mealChoice, setMealChoice] = useState<string | null>(sourceMealTypeId);
  const { data: mealTypes } = useMealTypes();
  const availableMealTypes = (mealTypes ?? []).filter(
    (meal) => meal.is_visible !== false
  );
  const labels = getMealTypeLabels(availableMealTypes, t);

  const isSingleFood = foodName !== undefined;
  const mealCopyTimeChoice =
    isSingleFood || isAllDayCopy ? undefined : copyTimeChoice;
  // Now follows the diary clock until the user chooses a meal themselves.
  const selectedMealTypeId =
    mealChoice ??
    pickMealTypeForTime(availableMealTypes, userHourMinute(timezone))?.id ??
    sourceMealTypeId;

  // Single foods have their own Now shortcut.
  const quickTargets: CopyQuickTarget[] = isSingleFood
    ? ['now', 'today', 'tomorrow']
    : ['today', 'tomorrow'];

  const applyQuickTarget = (nextShortcut: CopyQuickTarget) => {
    setTarget({ shortcut: nextShortcut });
    setMealChoice(nextShortcut === 'now' ? null : selectedMealTypeId);
    if (nextShortcut === 'now') {
      // Now also means the current time, shown in the time field so it can
      // still be changed.
      if (timeChoice) setCustomTime(clockInZone(timezone));
    } else if (quickTarget === 'now') {
      // Leaving Now for Today or Tomorrow drops the time Now set.
      setCustomTime(null);
    }
  };

  const quickTargetLabel = (nextTarget: CopyQuickTarget) => {
    if (nextTarget === 'now') return t('copyFoodEntryDialog.quick.now', 'Now');
    if (nextTarget === 'today')
      return t('copyFoodEntryDialog.quick.today', 'Today');
    return t('copyFoodEntryDialog.quick.tomorrow', 'Tomorrow');
  };

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setTarget(initialDate ? { day: initialDate } : { shortcut: null });
      setMealChoice(sourceMealTypeId);
      setCustomTime(null);
    }
  }

  // Recalculate the default on render so it follows late timezone updates.
  const targetDay = () => {
    if ('day' in target) return target.day;
    const today = todayInZone(timezone);
    return target.shortcut === 'tomorrow' ? addCalendarDays(today, 1) : today;
  };
  const day = targetDay();
  const selectedDate = day ? dayToPickerDate(day) : undefined;

  const isSourceMeal = (d: string) =>
    !isSingleFood &&
    d === sourceDate &&
    (isAllDayCopy || selectedMealTypeId === sourceMealTypeId);
  const sameMeal = day && isSourceMeal(day);
  const canCopy =
    !!selectedDate &&
    !isPending &&
    !sameMeal &&
    !mealCopyTimeChoice?.retry &&
    (isAllDayCopy ||
      (keepMealOption && selectedMealTypeId === KEEP_SOURCE_MEAL) ||
      labels.has(selectedMealTypeId));
  const handleCopyClick = () => {
    if (!canCopy) return;
    // Only explicit shortcuts follow the clock past midnight. Otherwise
    // copy to the day the user sees in the dialog.
    const formattedDate = quickTarget === null ? day : targetDay();
    if (!formattedDate || isSourceMeal(formattedDate)) return;
    info(
      loggingLevel,
      `Attempting to copy to date: ${formattedDate}, meal type: ${selectedMealTypeId}`
    );
    // Without a time choice, Now keeps meaning "log at the current time".
    const time = timeChoice
      ? customTime
      : quickTarget === 'now'
        ? clockInZone(timezone)
        : null;
    onCopy(formattedDate, selectedMealTypeId, quickTarget, time);
    if (isSingleFood) onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {isMove
              ? t('copyFoodEntryDialog.titleMove', 'Move {{food}}', {
                  food: foodName,
                })
              : isSingleFood
                ? t('copyFoodEntryDialog.titleFood', 'Copy {{food}}', {
                    food: foodName,
                  })
                : isAllDayCopy
                  ? t('copyFoodEntryDialog.titleAll', 'Copy Entire Day')
                  : t('copyFoodEntryDialog.title', 'Copy Food Entries')}
          </DialogTitle>
          <DialogDescription>
            {isMove
              ? t(
                  'copyFoodEntryDialog.descriptionMove',
                  'Pick the day, meal and time to move to.'
                )
              : isSingleFood
                ? t(
                    'copyFoodEntryDialog.descriptionFood',
                    'Log this food again now, or pick a date and meal type.'
                  )
                : isAllDayCopy
                  ? t(
                      'copyFoodEntryDialog.descriptionAll',
                      'Select the target date to copy all food entries from this day.'
                    )
                  : t(
                      'copyFoodEntryDialog.description',
                      'Select the target date and meal type to copy the food entries.'
                    )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">
              {isMove
                ? t('copyFoodEntryDialog.moveTo', 'Move to')
                : t('copyFoodEntryDialog.copyTo', 'Copy to')}
            </Label>
            <div className="col-span-3 flex flex-wrap gap-2">
              {quickTargets.map((target) => (
                <Button
                  key={target}
                  type="button"
                  size="sm"
                  variant={quickTarget === target ? 'default' : 'outline'}
                  aria-pressed={quickTarget === target}
                  onClick={() => applyQuickTarget(target)}
                >
                  {quickTargetLabel(target)}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="targetDate" className="text-right">
              {t('copyFoodEntryDialog.targetDate', 'Target Date')}
            </Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={'outline'}
                  className={cn(
                    'col-span-3 justify-start text-left font-normal',
                    !selectedDate && 'text-muted-foreground'
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {selectedDate ? (
                    <span>{format(selectedDate, 'PPP')}</span>
                  ) : (
                    <span>{t('common.pickADate', 'Pick a date')}</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  key={timezone}
                  mode="single"
                  defaultMonth={selectedDate}
                  selected={selectedDate}
                  onSelect={(date) => {
                    setTarget({ day: date && localDateToDay(date) });
                    setMealChoice(selectedMealTypeId);
                    debug(loggingLevel, 'Selected date in dialog:', date);
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
          {!isAllDayCopy && (
            <div className="grid grid-cols-4 items-start gap-4">
              <Label id="copyMealType-label" className="pt-1.5 text-right">
                {t('copyFoodEntryDialog.mealType', 'Meal Type')}
              </Label>
              {availableMealTypes.length === 0 ? (
                <span className="col-span-3 text-sm text-muted-foreground">
                  {t('common.loading', 'Loading...')}
                </span>
              ) : (
                <MealTypeButtons
                  labelledBy="copyMealType-label"
                  className="col-span-3"
                  options={[
                    ...(keepMealOption
                      ? [
                          {
                            value: KEEP_SOURCE_MEAL,
                            label: t(
                              'copyFoodEntryDialog.keepMeal',
                              'Same meal'
                            ),
                          },
                        ]
                      : []),
                    ...availableMealTypes.map((meal) => ({
                      value: meal.id,
                      label: labels.get(meal.id) ?? meal.name,
                    })),
                  ]}
                  value={selectedMealTypeId}
                  onChange={(value) => {
                    setMealChoice(value);
                    debug(loggingLevel, 'Selected meal type in dialog:', value);
                  }}
                />
              )}
            </div>
          )}
          {timeChoice && (
            <div className="grid grid-cols-4 items-start gap-4">
              <Label id="copyTime-label" className="pt-1.5 text-right">
                {t('copyFoodEntryDialog.time', 'Time')}
              </Label>
              <div
                className="col-span-3 flex flex-wrap items-center gap-2"
                role="group"
                aria-labelledby="copyTime-label"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={customTime === null ? 'default' : 'outline'}
                  aria-pressed={customTime === null}
                  onClick={() => setCustomTime(null)}
                >
                  {timeChoice.count > 1
                    ? t('copyFoodEntryDialog.keepTimes', 'Keep their times')
                    : timeChoice.originalTime
                      ? t('copyFoodEntryDialog.keepTimeAt', 'Keep {{time}}', {
                          time: formatTimeOfDayString(
                            timeChoice.originalTime,
                            timeFormat
                          ),
                        })
                      : t('copyFoodEntryDialog.keepNoTime', 'No time')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={customTime !== null ? 'default' : 'outline'}
                  aria-pressed={customTime !== null}
                  onClick={() =>
                    setCustomTime(
                      (current) =>
                        current ??
                        timeChoice.originalTime?.slice(0, 5) ??
                        clockInZone(timezone)
                    )
                  }
                >
                  {t('copyFoodEntryDialog.setTime', 'Set a time')}
                </Button>
                {customTime !== null && (
                  <TimeInput
                    aria-labelledby="copyTime-label"
                    value={customTime}
                    onChange={(value) => value && setCustomTime(value)}
                    className="w-36"
                  />
                )}
              </div>
            </div>
          )}
        </div>
        {mealCopyTimeChoice && (
          <CopyTimeToggle {...mealCopyTimeChoice} shortcut={shortcut} />
        )}
        {sameMeal && (
          <p role="status" className="text-sm text-muted-foreground">
            {t(
              'copyFoodEntryDialog.sameMeal',
              'Choose a different date or meal type.'
            )}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={handleCopyClick} disabled={!canCopy}>
            {isMove
              ? t('copyFoodEntryDialog.moveButton', 'Move')
              : t('copyFoodEntryDialog.copyButton', 'Copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CopyFoodEntryDialog;
