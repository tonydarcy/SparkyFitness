import type { ComponentType, ReactNode } from 'react';
import type { DiaryViewMode } from '@/utils/diaryTimeline';
import WidgetGrid from '@/components/widgets/WidgetGrid';
import { diaryDefaultLayouts } from '@/utils/dashboardLayout';

export interface DiaryWidget {
  key: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  render: () => ReactNode;
  /** Drop the frame outside edit mode (meal cards form one timeline). */
  seamless?: boolean;
  /** With `seamless`, whether to draw the timeline rail (default true). */
  rail?: boolean;
}

interface DiaryWidgetGridProps {
  widgets: DiaryWidget[];
  toolbarContainer?: HTMLElement | null;
  viewMode: DiaryViewMode;
}

// Each view keeps its own saved layout: the timeline view has no meal tiles,
// so sharing one row would drop the user's meal arrangement on every switch.
const PAGE_KEYS: Record<DiaryViewMode, string> = {
  meals: 'diary',
  timeline: 'diary-timeline',
};

// Shown in the default and reset layout, but not added to a layout a person
// saved before the widget existed.
const HIDDEN_BY_DEFAULT = ['weight'];

const DiaryWidgetGrid = ({
  widgets,
  toolbarContainer,
  viewMode,
}: DiaryWidgetGridProps) => (
  <WidgetGrid
    key={viewMode}
    pageKey={PAGE_KEYS[viewMode]}
    widgets={widgets}
    generateDefaultLayouts={diaryDefaultLayouts}
    hiddenByDefault={HIDDEN_BY_DEFAULT}
    toolbarContainer={toolbarContainer}
  />
);

export default DiaryWidgetGrid;
