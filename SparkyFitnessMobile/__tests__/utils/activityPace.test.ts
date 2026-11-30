import { manualActivityPaceSeconds } from '../../src/utils/activityPace';

describe('manualActivityPaceSeconds', () => {
  it('works out seconds per unit from minutes and distance', () => {
    expect(manualActivityPaceSeconds('26.5', '5')).toBeCloseTo(318);
    expect(manualActivityPaceSeconds('60', '6.2')).toBeCloseTo(580.65, 1);
  });

  it('accepts a comma decimal', () => {
    expect(manualActivityPaceSeconds('30', '5,0')).toBe(360);
  });

  it('needs both values above zero', () => {
    expect(manualActivityPaceSeconds('', '5')).toBeNull();
    expect(manualActivityPaceSeconds('30', '0')).toBeNull();
    expect(manualActivityPaceSeconds('abc', '5')).toBeNull();
  });

  it('drops a pace slower than an hour per unit', () => {
    expect(manualActivityPaceSeconds('120', '1')).toBeNull();
  });

  it('keeps a sub-minute pace', () => {
    expect(manualActivityPaceSeconds('1', '2')).toBe(30);
  });
});
