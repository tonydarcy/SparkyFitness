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
  pickMealTypeForTime,
  todayInZone,
  userHourMinute,
} from '@workspace/shared';
import { MealTypeButtons } from '@/components/MealTypeButtons';
import { TimeInput } from '@/components/ui/TimeInput';
import { formatTimeOfDayString } from '@/utils/timeFormatters';
import { Label } from '@/components/ui/label';
import { usePreferences } from '@/contexts/PreferencesContext';
import { debug, info, warn } from '@/utils/logging';
import { useMealTypes } from '@/hooks/Diary/useMealTypes';

export type CopyQuickTarget = 'now' | 'today' | 'tomorrow';

/** Meal-type choice that keeps each copied food in the meal it came from. */
export const KEEP_SOURCE_MEAL = '__keep_source_meal__';

interface CopyFoodEntryDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * `quickTarget` is the quick choice behind the date, if one was used.
   * `time` is the 'HH:MM' picked for every item, or null to keep each item's
   * own time (always null without `timeChoice`).
   */
  onCopy: (
    targetDate: string,
    targetMealType: string,
    quickTarget: CopyQuickTarget | null,
    time: string | null
  ) => void;
  sourceMealType: string;
  /**
   * Set when copying foods instead of a whole meal or day: one food's name, or
   * a label such as "3 foods" for several picked foods.
   */
  foodName?: string;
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
}

const CopyFoodEntryDialog = ({
  isOpen,
  onClose,
  onCopy,
  sourceMealType,
  foodName,
  keepMealOption = false,
  timeChoice,
  mode = 'copy',
  initialDate,
}: CopyFoodEntryDialogProps) => {
  const { t } = useTranslation();
  const { formatDateInUserTimezone, loggingLevel, timezone, timeFormat } =
    usePreferences();
  const isMove = mode === 'move';
  // null keeps each food's own time; 'HH:MM' logs every food at that time.
  const [customTime, setCustomTime] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(() =>
    initialDate ? dayToPickerDate(initialDate) : new Date()
  );
  const [selectedMealType, setSelectedMealType] =
    useState<string>(sourceMealType);

  const { data: availableMealTypes } = useMealTypes();

  const isAllDayCopy = sourceMealType === 'all';
  const isSingleFood = foodName !== undefined;
  const [quickTarget, setQuickTarget] = useState<CopyQuickTarget | null>(null);
  // Now logs a single food at the current time. Copying a meal or a day keeps
  // each entry's own time, so those get Today and Tomorrow only.
  const quickTargets: CopyQuickTarget[] = isSingleFood
    ? ['now', 'today', 'tomorrow']
    : ['today', 'tomorrow'];

  const applyQuickTarget = (target: CopyQuickTarget) => {
    // The picker shows the same preference-timezone day the copy submits.
    const today = todayInZone(timezone);
    setSelectedDate(
      dayToPickerDate(target === 'tomorrow' ? addCalendarDays(today, 1) : today)
    );
    // Now also picks the meal for the current time of day; Today and Tomorrow
    // keep the meal already chosen.
    if (target === 'now') {
      const mealType = pickMealTypeForTime(
        availableMealTypes ?? [],
        userHourMinute(timezone)
      );
      if (mealType) setSelectedMealType(mealType.name);
      // Now also means the current time, shown in the time field so it can
      // still be changed.
      if (timeChoice) setCustomTime(clockInZone(timezone));
    } else if (quickTarget === 'now') {
      // Leaving Now for Today or Tomorrow drops the time Now set.
      setCustomTime(null);
    }
    setQuickTarget(target);
  };

  const quickTargetLabel = (target: CopyQuickTarget) => {
    if (target === 'now') return t('copyFoodEntryDialog.quick.now', 'Now');
    if (target === 'today')
      return t('copyFoodEntryDialog.quick.today', 'Today');
    return t('copyFoodEntryDialog.quick.tomorrow', 'Tomorrow');
  };

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setSelectedMealType(sourceMealType);
      setQuickTarget(null);
      setCustomTime(null);
    }
  }

  const handleCopyClick = () => {
    if (selectedDate) {
      // Quick targets resolve against the preference timezone's calendar day,
      // so a browser in another zone (or a DST change) can't shift them.
      const formattedDate = quickTarget
        ? addCalendarDays(
            todayInZone(timezone),
            quickTarget === 'tomorrow' ? 1 : 0
          )
        : formatDateInUserTimezone(selectedDate, 'yyyy-MM-dd');
      info(
        loggingLevel,
        `Attempting to copy to date: ${formattedDate}, meal type: ${selectedMealType}`
      );
      // Without a time choice, Now keeps meaning "log at the current time".
      const time = timeChoice
        ? customTime
        : quickTarget === 'now'
          ? clockInZone(timezone)
          : null;
      onCopy(formattedDate, selectedMealType, quickTarget, time);
      onClose();
    } else {
      warn(loggingLevel, 'No date selected for copying.');
    }
  };

  const getDisplayName = (name: string) => {
    const lower = name.toLowerCase();
    if (lower === 'breakfast') return t('common.breakfast', 'Breakfast');
    if (lower === 'lunch') return t('common.lunch', 'Lunch');
    if (lower === 'dinner') return t('common.dinner', 'Dinner');
    if (lower === 'snacks') return t('common.snacks', 'Snacks');
    return name;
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
                  mode="single"
                  selected={selectedDate}
                  onSelect={(date) => {
                    setSelectedDate(date);
                    setQuickTarget(null);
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
              {availableMealTypes?.length === 0 ? (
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
                    ...(availableMealTypes ?? []).map((meal) => ({
                      value: meal.name,
                      label: getDisplayName(meal.name),
                    })),
                  ]}
                  value={selectedMealType}
                  onChange={(value) => {
                    setSelectedMealType(value);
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
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={handleCopyClick} disabled={!selectedDate}>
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
