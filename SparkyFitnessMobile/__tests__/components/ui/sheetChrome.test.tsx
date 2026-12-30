import React from 'react';
import { Platform, Text } from 'react-native';
import { render, renderHook, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useSheetEdgeInsets,
  useSheetPresence,
} from '../../../src/components/ui/sheetChrome';

jest.mock('react-native-screens', () => ({
  FullWindowOverlay: ({ children }: { children: React.ReactNode }) => children,
}));

const frame = { x: 0, y: 0, width: 951, height: 669 };

function Probe() {
  const { sheetStyle } = useSheetEdgeInsets();
  return <Text testID="probe">{JSON.stringify(sheetStyle)}</Text>;
}

const renderWith = (insets: {
  top: number;
  bottom: number;
  left: number;
  right: number;
}) =>
  render(
    <SafeAreaProvider initialMetrics={{ insets, frame }}>
      <Probe />
    </SafeAreaProvider>
  );

const setIosVersion = (version: string) =>
  Object.defineProperty(Platform, 'Version', {
    value: version,
    configurable: true,
  });

describe('useSheetEdgeInsets', () => {
  const original = Platform.Version;
  afterEach(() => setIosVersion(String(original)));

  it('moves the whole sheet off the vertical bar strip on the trailing edge in the wide pose', () => {
    setIosVersion('27.2');
    renderWith({ top: 0, bottom: 0, left: 0, right: 96 });
    expect(JSON.parse(screen.getByTestId('probe').props.children)).toEqual({
      marginLeft: 0,
      marginRight: 96,
    });
  });

  it('does not move the sheet for a notched iPhone in landscape (side insets, no vertical bar)', () => {
    // Vertical bars arrived with iOS 27.1; an earlier system never shows them.
    setIosVersion('26.4');
    renderWith({ top: 0, bottom: 21, left: 59, right: 59 });
    expect(JSON.parse(screen.getByTestId('probe').props.children)).toEqual({
      marginLeft: 0,
      marginRight: 0,
    });
  });
});

describe('useSheetPresence', () => {
  const makeSheet = () => {
    const sheet = { present: jest.fn(), dismiss: jest.fn() };
    const ref = { current: sheet } as unknown as Parameters<
      typeof useSheetPresence
    >[0];
    const { result } = renderHook(() => useSheetPresence(ref));
    return { sheet, presence: result.current };
  };

  it('never dismisses a sheet that was not presented', () => {
    const { sheet, presence } = makeSheet();
    presence.dismiss();
    expect(sheet.dismiss).not.toHaveBeenCalled();
  });

  it('dismisses an open sheet, and not again once it has closed', () => {
    const { sheet, presence } = makeSheet();
    presence.present();
    expect(sheet.present).toHaveBeenCalledTimes(1);
    presence.dismiss();
    expect(sheet.dismiss).toHaveBeenCalledTimes(1);
    presence.onDismiss();
    presence.dismiss();
    expect(sheet.dismiss).toHaveBeenCalledTimes(1);
  });
});
