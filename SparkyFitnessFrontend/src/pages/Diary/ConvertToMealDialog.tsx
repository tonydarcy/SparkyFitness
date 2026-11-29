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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { debug } from '@/utils/logging';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useCreateMealFromDiaryMutation } from '@/hooks/Diary/useMealTypes';
import { useCreateMealMutation } from '@/hooks/Foods/useMeals';
import {
  mealFoodsFromDiaryEntries,
  suggestMealNameFromFoods,
} from '@workspace/shared';
import type { FoodEntry } from '@/types/food';

interface ConvertToMealDialogProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: string;
  mealType: string;
  /**
   * Foods picked in the diary: the meal is made from these instead of the
   * whole meal type on `selectedDate`.
   */
  entries?: FoodEntry[];
  /** Called once the meal is saved. */
  onCreated?: () => void;
}

const ConvertToMealDialog = ({
  isOpen,
  onClose,
  selectedDate,
  mealType,
  entries,
  onCreated,
}: ConvertToMealDialogProps) => {
  const { t } = useTranslation();
  const { loggingLevel } = usePreferences();
  const picked = entries ? mealFoodsFromDiaryEntries(entries) : null;
  const [mealName, setMealName] = useState(() =>
    picked
      ? // Named after the foods that made it in, not the ones left out.
        suggestMealNameFromFoods(picked.foods.map((food) => food.food_name))
      : `${t(`common.${mealType}`, mealType)} - ${selectedDate}`
  );
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);

  const { mutate: createMealFromDiary, isPending: isDiaryPending } =
    useCreateMealFromDiaryMutation();
  const { mutate: createMeal, isPending: isMealPending } =
    useCreateMealMutation();
  const isLoading = isDiaryPending || isMealPending;

  const handleSubmit = async () => {
    debug(loggingLevel, 'ConvertToMealDialog: Submitting new meal with data:', {
      mealName,
      description,
      isPublic,
      selectedDate,
      mealType,
    });
    if (picked) {
      createMeal(
        {
          mealPayload: {
            name: mealName.trim(),
            description: description || undefined,
            is_public: isPublic,
            foods: picked.foods,
          },
        },
        {
          onSuccess: () => {
            onCreated?.();
            onClose();
          },
        }
      );
      return;
    }
    createMealFromDiary(
      {
        date: selectedDate,
        mealType,
        mealName,
        description,
        isPublic,
      },
      {
        onSuccess: () => {
          onClose();
        },
      }
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent requireConfirmation className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {picked
              ? t(
                  'mealCreation.fromFoodsTitle',
                  'Create a meal from {{count}} foods',
                  {
                    count: picked.foods.length,
                  }
                )
              : t('mealCreation.convertToMeal', 'Create Meal from Diary')}
          </DialogTitle>
          <DialogDescription>
            {picked
              ? t(
                  'mealCreation.fromFoodsDescription',
                  'Saves these foods, in the amounts you logged, as a meal you can log again in one go. Your diary stays as it is.'
                )
              : t(
                  'mealCreation.enterDetails',
                  'Enter details for your new meal template.'
                )}
            {picked && picked.skipped > 0 && (
              <>
                <br />
                <span className="text-amber-600 dark:text-amber-400">
                  {t(
                    'mealCreation.fromFoodsSkipped',
                    '{{count}} foods are no longer in your food library, so they are left out.',
                    { count: picked.skipped }
                  )}
                </span>
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="mealName" className="text-right">
              {t('mealCreation.mealName', 'Meal Name')}
            </Label>
            <Input
              id="mealName"
              value={mealName}
              onChange={(e) => setMealName(e.target.value)}
              className="col-span-3"
              disabled={isLoading}
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="description" className="text-right">
              {t('mealCreation.description', 'Description')}
            </Label>
            <Input
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="col-span-3"
              disabled={isLoading}
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="isPublic" className="text-right">
              {t('mealCreation.makePublic', 'Make Public')}
            </Label>
            <Switch
              id="isPublic"
              checked={isPublic}
              onCheckedChange={setIsPublic}
              className="col-span-3"
              disabled={isLoading}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={
              isLoading ||
              !mealName.trim() ||
              (picked !== null && picked.foods.length === 0)
            }
          >
            {isLoading
              ? t('common.creating', 'Creating...')
              : t('common.create', 'Create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ConvertToMealDialog;
