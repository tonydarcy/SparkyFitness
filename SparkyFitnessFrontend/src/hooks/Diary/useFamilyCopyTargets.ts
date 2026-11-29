import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { foodEntryCopyToUserFingerprint } from '@workspace/shared';
import { copySelectedFoodEntriesToUser } from '@/api/Diary/foodEntryService';
import type { FoodEntry } from '@/types/food';
import { useAuth } from '@/hooks/useAuth';
import { useActiveUser } from '@/contexts/ActiveUserContext';
import { useFamilyAccess } from '@/hooks/Settings/useFamilyAccess';

/**
 * Family members whose diary this person may copy food into or out of: an
 * active, approved, unexpired grant to the active user with both diary
 * management and food library access. `label` is their name, else email.
 */
export function useFamilyCopyTargets() {
  const { user } = useAuth();
  const { accessibleUsers } = useActiveUser();
  const { data: familyAccess = [] } = useFamilyAccess(user?.activeUserId);
  return familyAccess
    .filter(
      (access) =>
        user &&
        access.family_user_id === user.activeUserId &&
        access.is_active &&
        access.status === 'active' &&
        access.access_permissions.can_manage_diary &&
        access.access_permissions.can_view_food_library &&
        (!access.access_end_date ||
          new Date(access.access_end_date) > new Date())
    )
    .map((access) => {
      const match = accessibleUsers.find(
        (u) => u.user_id === access.owner_user_id
      );
      return {
        id: access.id,
        userId: access.owner_user_id,
        label:
          match?.full_name ||
          access.owner_full_name ||
          match?.email ||
          access.owner_email ||
          '',
      };
    });
}

/**
 * Copies picked diary foods into a family member's diary, one request per
 * target meal (`groups` maps a meal type id to its foods).
 */
export function useCopyFoodsToFamilyMutation(onSuccess: () => void) {
  const { t } = useTranslation();
  return useMutation({
    mutationFn: async ({
      familyUserId,
      sourceDate,
      targetDate,
      groups,
    }: {
      familyUserId: string;
      sourceDate: string;
      targetDate: string;
      groups: Map<string, FoodEntry[]>;
    }) => {
      for (const [targetMealType, group] of groups) {
        await copySelectedFoodEntriesToUser({
          familyUserId,
          sourceDate,
          targetDate,
          targetMealType,
          entries: group.map((entry) => ({
            entryId: entry.id,
            quantity: Number(entry.quantity),
            sourceFingerprint: foodEntryCopyToUserFingerprint(entry),
          })),
        });
      }
    },
    onSuccess,
    meta: {
      successMessage: t(
        'diary.familyCopy.success',
        'Foods copied to their diary.'
      ),
      errorMessage: t(
        'diary.familyCopy.error',
        'Could not copy the foods. If the day changed, check it and try again.'
      ),
    },
  });
}
