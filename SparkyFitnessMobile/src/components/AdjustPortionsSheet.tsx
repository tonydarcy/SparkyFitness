import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  BottomSheetModal,
  BottomSheetTextInput,
  BottomSheetView,
} from '@gorhom/bottom-sheet';
import { useCSSVariable } from 'uniwind';
import { MAX_PORTION_PERCENT } from '@workspace/shared';
import Button from './ui/Button';
import {
  sheetContainer,
  useSheetBackdrop,
  useSheetEdgeInsets,
  useSheetHardwareBack,
  useSheetPresence,
} from './ui/sheetChrome';
import { parseDecimalInput } from '../utils/numericInput';

const PORTION_PRESETS = [50, 75, 150, 200];

export interface AdjustPortionsSheetRef {
  present: (count: number) => void;
  dismiss: () => void;
}

interface AdjustPortionsSheetProps {
  isPending?: boolean;
  /** `factor` multiplies each picked item's amount (1.5 = 150%). */
  onApply: (factor: number) => void;
}

/** Scales the portions of the picked diary rows by a percentage. */
const AdjustPortionsSheet = forwardRef<
  AdjustPortionsSheetRef,
  AdjustPortionsSheetProps
>(({ isPending = false, onApply }, ref) => {
  const { t } = useTranslation();
  const bottomSheetRef = useRef<BottomSheetModal>(null);
  const sheet = useSheetPresence(bottomSheetRef);
  const { sheetStyle } = useSheetEdgeInsets();
  const [surfaceBg, textMuted, accentPrimary] = useCSSVariable([
    '--color-surface',
    '--color-text-muted',
    '--color-accent-primary',
  ]) as [string, string, string];
  const [count, setCount] = useState(0);
  // Nothing is picked at first, so Apply never resizes by a default.
  const [percentText, setPercentText] = useState('');

  useImperativeHandle(ref, () => ({
    present: (picked) => {
      setCount(picked);
      setPercentText('');
      sheet.present();
    },
    dismiss: sheet.dismiss,
  }));

  const percent = parseDecimalInput(percentText);
  const valid =
    Number.isFinite(percent) &&
    percent > 0 &&
    percent <= MAX_PORTION_PERCENT &&
    percent !== 100;
  const renderBackdrop = useSheetBackdrop();

  // Android Back closes the sheet instead of leaving the Diary. Set from both
  // onAnimate and onChange (onAnimate can be dropped), cleared in onDismiss.
  const [isOpen, setIsOpen] = useState(false);
  const handleAnimate = useCallback((_from: number, toIndex: number) => {
    if (toIndex >= 0) setIsOpen(true);
  }, []);
  const handleChange = useCallback((index: number) => {
    if (index >= 0) setIsOpen(true);
  }, []);
  const handleDismiss = useCallback(() => {
    setIsOpen(false);
    sheet.onDismiss();
  }, [sheet]);
  useSheetHardwareBack(isOpen, () => bottomSheetRef.current?.dismiss());

  return (
    <BottomSheetModal
      ref={bottomSheetRef}
      style={sheetStyle}
      enableDynamicSizing
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      android_keyboardInputMode="adjustPan"
      containerComponent={sheetContainer}
      backdropComponent={renderBackdrop}
      backgroundStyle={{ backgroundColor: surfaceBg }}
      handleIndicatorStyle={{ backgroundColor: textMuted }}
      onAnimate={handleAnimate}
      onChange={handleChange}
      onDismiss={handleDismiss}
    >
      <BottomSheetView className="px-5 pb-safe-or-8">
        <Text className="text-lg font-semibold text-text-primary text-center">
          {t('diarySelection.portionsTitle', {
            count,
            defaultValue: 'Adjust {{count}} portions',
            defaultValue_one: 'Adjust {{count}} portion',
            defaultValue_other: 'Adjust {{count}} portions',
          })}
        </Text>
        <Text className="text-sm text-text-secondary text-center mt-1 mb-4">
          {t('diarySelection.portionsHint', {
            defaultValue:
              'Each amount is multiplied, so 50% halves it and 200% doubles it.',
          })}
        </Text>
        <View className="flex-row flex-wrap justify-center gap-2 mb-4">
          {PORTION_PRESETS.map((preset) => {
            const selected = percent === preset;
            return (
              <TouchableOpacity
                key={preset}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setPercentText(String(preset))}
                activeOpacity={0.7}
                className="rounded-full py-2 px-4 border"
                style={{
                  backgroundColor: selected ? accentPrimary : 'transparent',
                  borderColor: selected ? accentPrimary : textMuted,
                }}
              >
                <Text
                  className="text-sm font-medium"
                  style={{ color: selected ? '#fff' : textMuted }}
                >
                  {t('diarySelection.percent', {
                    defaultValue: '{{value}}%',
                    value: preset,
                  })}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View className="flex-row items-center justify-center gap-2 mb-4">
          <BottomSheetTextInput
            value={percentText}
            onChangeText={setPercentText}
            keyboardType="decimal-pad"
            accessibilityLabel={t('diarySelection.customPercent', {
              defaultValue: 'Custom percentage',
            })}
            className="w-24 rounded-lg border border-border-subtle bg-raised px-3 py-2 text-center text-base text-text-primary"
          />
          <Text className="text-base text-text-secondary">
            {t('diarySelection.percentSign', { defaultValue: '%' })}
          </Text>
        </View>
        <Button
          variant="primary"
          disabled={!valid || isPending}
          onPress={() => {
            if (!valid) return;
            onApply(percent / 100);
            bottomSheetRef.current?.dismiss();
          }}
        >
          {t('diarySelection.applyPortions', { defaultValue: 'Apply' })}
        </Button>
      </BottomSheetView>
    </BottomSheetModal>
  );
});

AdjustPortionsSheet.displayName = 'AdjustPortionsSheet';

export default AdjustPortionsSheet;
