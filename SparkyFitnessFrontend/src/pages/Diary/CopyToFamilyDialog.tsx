import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarIcon } from 'lucide-react';
import { dayToPickerDate } from '@workspace/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { MealTypeButtons } from '@/components/MealTypeButtons';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useMealTypes } from '@/hooks/Diary/useMealTypes';
import {
  useCopyFoodsToFamilyMutation,
  useFamilyCopyTargets,
} from '@/hooks/Diary/useFamilyCopyTargets';
import type { FoodEntry } from '@/types/food';

const KEEP_MEAL = '__keep_meal__';

interface CopyToFamilyDialogProps {
  sourceDate: string;
  entries: FoodEntry[];
  onClose: () => void;
  onCopied: () => void;
}

/**
 * Copies picked foods into a family member's diary. "Same meal" sends one
 * request per meal the foods came from, since each request takes one meal.
 */
const CopyToFamilyDialog = ({
  sourceDate,
  entries,
  onClose,
  onCopied,
}: CopyToFamilyDialogProps) => {
  const { t } = useTranslation();
  const { formatDateInUserTimezone, formatDate } = usePreferences();
  const members = useFamilyCopyTargets();
  const { data: mealTypes = [] } = useMealTypes();
  const [memberId, setMemberId] = useState<string | null>(null);
  const [targetDate, setTargetDate] = useState(sourceDate);
  const [mealChoice, setMealChoice] = useState(KEEP_MEAL);
  const familyUserId = memberId ?? members[0]?.userId ?? null;

  // The server finds the meal among the family member's own meal types, so
  // it is sent by name: a custom meal's id exists only in this diary.
  const mealNameOf = (entry: FoodEntry) =>
    mealTypes.find((mt) => mt.id === entry.meal_type_id)?.name ??
    entry.meal_type;

  const copy = useCopyFoodsToFamilyMutation(() => {
    onCopied();
    onClose();
  });
  const runCopy = () => {
    if (!familyUserId) return;
    const groups = new Map<string, FoodEntry[]>();
    for (const entry of entries) {
      const mealName =
        mealChoice === KEEP_MEAL
          ? mealNameOf(entry)
          : mealTypes.find((mt) => mt.id === mealChoice)?.name;
      if (!mealName) continue;
      groups.set(mealName, [...(groups.get(mealName) ?? []), entry]);
    }
    copy.mutate({ familyUserId, sourceDate, targetDate, groups });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            {t('diary.familyCopy.title', 'Copy {{count}} foods to family', {
              count: entries.length,
            })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'diary.familyCopy.description',
              'The foods are added to their diary. Yours stays as it is.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label id="familyMember-label">
              {t('diary.familyCopy.member', 'Copy to')}
            </Label>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-labelledby="familyMember-label"
            >
              {members.map((member) => (
                <Button
                  key={member.id}
                  type="button"
                  size="sm"
                  variant={
                    familyUserId === member.userId ? 'default' : 'outline'
                  }
                  aria-pressed={familyUserId === member.userId}
                  onClick={() => setMemberId(member.userId)}
                >
                  {member.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>{t('diary.familyCopy.date', 'Day')}</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="justify-start font-normal">
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {formatDate(targetDate)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={dayToPickerDate(targetDate)}
                  onSelect={(date) =>
                    date &&
                    setTargetDate(formatDateInUserTimezone(date, 'yyyy-MM-dd'))
                  }
                />
              </PopoverContent>
            </Popover>
          </div>
          <div className="grid gap-2">
            <Label id="familyMeal-label">
              {t('diary.familyCopy.meal', 'Meal')}
            </Label>
            <MealTypeButtons
              labelledBy="familyMeal-label"
              options={[
                {
                  value: KEEP_MEAL,
                  label: t('copyFoodEntryDialog.keepMeal', 'Same meal'),
                },
                ...mealTypes.map((mt) => ({ value: mt.id, label: mt.name })),
              ]}
              value={mealChoice}
              onChange={setMealChoice}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button disabled={!familyUserId || copy.isPending} onClick={runCopy}>
            {copy.isPending
              ? t('diary.familyCopy.copying', 'Copying...')
              : t('diary.familyCopy.copy', 'Copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CopyToFamilyDialog;
