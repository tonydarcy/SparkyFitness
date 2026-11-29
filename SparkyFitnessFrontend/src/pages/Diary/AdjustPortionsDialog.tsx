import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_PORTION_PERCENT } from '@workspace/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NumericInput } from '@/components/NumericInput';

const PRESETS = [0.5, 0.75, 1.5, 2] as const;

interface AdjustPortionsDialogProps {
  count: number;
  onClose: () => void;
  /** `factor` multiplies every picked amount (0.5 halves it). */
  onApply: (factor: number) => void;
}

/** Scales every picked food (and logged meal's servings) by one factor. */
const AdjustPortionsDialog = ({
  count,
  onClose,
  onApply,
}: AdjustPortionsDialogProps) => {
  const { t } = useTranslation();
  // Kept as a percentage: "75 %" reads more plainly than "× 0.75".
  // Nothing is picked at first, so Apply never resizes by a default.
  const [percent, setPercent] = useState<number | undefined>(undefined);
  const valid =
    percent !== undefined &&
    percent > 0 &&
    percent <= MAX_PORTION_PERCENT &&
    percent !== 100;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {t('diary.portions.title', 'Change {{count}} portions', { count })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'diary.portions.description',
              'Every selected item is resized by the same amount. You can undo it afterwards.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="flex flex-wrap gap-2" role="group">
            {PRESETS.map((factor) => {
              const value = factor * 100;
              return (
                <Button
                  key={factor}
                  type="button"
                  size="sm"
                  variant={percent === value ? 'default' : 'outline'}
                  aria-pressed={percent === value}
                  onClick={() => setPercent(value)}
                >
                  {t('diary.portions.preset', '{{percent}}%', {
                    percent: value,
                  })}
                </Button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="portionPercent">
              {t('diary.portions.custom', 'Or set the size')}
            </Label>
            <div className="w-24">
              <NumericInput
                id="portionPercent"
                value={percent}
                decimals={0}
                onValueChange={setPercent}
              />
            </div>
            <span className="text-sm text-muted-foreground">
              {t('diary.portions.ofCurrent', '% of what is logged now')}
            </span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            disabled={!valid}
            onClick={() => {
              if (!valid) return;
              onApply(percent / 100);
              onClose();
            }}
          >
            {t('diary.portions.apply', 'Change portions')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AdjustPortionsDialog;
