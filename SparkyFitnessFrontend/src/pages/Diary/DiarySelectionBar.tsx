import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRightLeft,
  Copy,
  Scale,
  Trash2,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DiarySelection } from '@/hooks/Diary/useDiarySelection';

/** What can be done with the rows picked in select mode. */
export type DiarySelectionAction =
  'copy' | 'move' | 'meal' | 'portions' | 'family' | 'delete';

interface DiarySelectionBarProps {
  selection: DiarySelection;
  onAction: (action: DiarySelectionAction) => void;
  /** Offer Family only when someone has given this diary copy access. */
  showFamily: boolean;
  busy?: boolean;
}

/**
 * The floating bar of select mode: how many rows are picked, Select all,
 * Cancel and the actions. Portalled to the body: the diary's grid layout moves
 * its widgets with CSS transforms, which would pin a fixed bar to the widget
 * instead of the window. It floats so the actions stay in reach however far
 * the day is scrolled, above the phone-width tab bar.
 */
const DiarySelectionBar = ({
  selection,
  onAction,
  showFamily,
  busy = false,
}: DiarySelectionBarProps) => {
  const { t } = useTranslation();
  const { selecting, end } = selection;

  // Escape leaves select mode, unless it is closing a dialog on top.
  useEffect(() => {
    if (!selecting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return;
      }
      end();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selecting, end]);

  if (!selecting) return null;

  const count = selection.items.length;
  const hasLoggedMeal = selection.items.some(
    (item) => item.kind === 'foodEntryMeal'
  );
  const foodsOnly = t(
    'diary.selection.foodsOnly',
    'Works with foods only. Unselect logged meals to use it.'
  );
  const actions: {
    action: DiarySelectionAction;
    icon: LucideIcon;
    label: string;
    /** Why the action is unavailable for these picks, if it is. */
    blockedBy?: string;
  }[] = [
    { action: 'copy', icon: Copy, label: t('diary.selection.copy', 'Copy') },
    {
      action: 'move',
      icon: ArrowRightLeft,
      label: t('diary.selection.move', 'Move'),
    },
    {
      action: 'portions',
      icon: Scale,
      label: t('diary.selection.portions', 'Portions'),
    },
    {
      action: 'meal',
      icon: UtensilsCrossed,
      label: t('diary.selection.saveAsMeal', 'Save as meal'),
      blockedBy: hasLoggedMeal ? foodsOnly : undefined,
    },
    ...(showFamily
      ? [
          {
            action: 'family' as const,
            icon: Users,
            label: t('diary.selection.family', 'Family'),
            blockedBy: hasLoggedMeal ? foodsOnly : undefined,
          },
        ]
      : []),
    {
      action: 'delete',
      icon: Trash2,
      label: t('diary.selection.delete', 'Delete'),
    },
  ];

  return createPortal(
    <div
      role="toolbar"
      aria-label={t('diary.selection.toolbar', 'Selected items')}
      className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border bg-background px-3 py-2 shadow-2xl sm:bottom-6"
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium" aria-live="polite">
          {count === 0
            ? t('diary.selection.tapToSelect', 'Tap foods or meals to select')
            : t('diary.selection.count', '{{count}} selected', { count })}
        </span>
        <Button size="sm" variant="ghost" onClick={selection.toggleAll}>
          {selection.allSelected
            ? t('diary.selection.clear', 'Clear')
            : t('diary.selection.selectAll', 'Select all')}
        </Button>
        <Button size="sm" variant="outline" onClick={selection.end}>
          {t('common.cancel', 'Cancel')}
        </Button>
      </div>
      <div
        className={`mt-1 grid gap-1 border-t pt-1 ${
          actions.length === 6 ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'
        }`}
      >
        {actions.map(({ action, icon: Icon, label, blockedBy }) => (
          <Button
            key={action}
            size="sm"
            variant="ghost"
            className={`h-auto flex-col gap-0.5 whitespace-normal px-1 py-1.5 text-xs leading-tight ${
              action === 'delete'
                ? 'text-destructive hover:text-destructive'
                : ''
            }`}
            disabled={count === 0 || busy || !!blockedBy}
            title={blockedBy}
            onClick={() => onAction(action)}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </Button>
        ))}
      </div>
      {hasLoggedMeal && (
        <p className="mt-1 text-center text-xs text-muted-foreground">
          {showFamily
            ? t(
                'diary.selection.mealsNote',
                'Save as meal and Family work with foods, not logged meals.'
              )
            : t(
                'diary.selection.saveOnlyNote',
                'Save as meal works with foods, not logged meals.'
              )}
        </p>
      )}
    </div>,
    document.body
  );
};

export default DiarySelectionBar;
