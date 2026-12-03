/**
 * The ONE list of project sections. The project page, the phone bottom bar, the "More" sheet, the tablet row, the desktop
 * sidebar and the Home grid are all built from this list, so adding, removing or switching off a feature is a one-line
 * change here (plus its label and icon in app/projects/[id]/page.tsx, which TypeScript insists on) and the layout adjusts.
 * Pure data, no React: tests/features.test.tsx checks the layout rules below.
 */
export type FeatureId =
  | 'home' | 'materials' | 'figures' | 'course' | 'quiz' | 'exam' | 'ask' | 'flashcards' | 'snap' | 'plan' | 'study' | 'analysis' | 'progress' | 'research' | 'group';
export type GroupId = 'learn' | 'practise' | 'help' | 'track';

export interface Feature {
  id: FeatureId;
  /** Which Home heading the tile sits under. No group = not a tile (Home itself, Figures). */
  group?: GroupId;
  /** On the phone bottom bar. Exactly four may be primary: the bar has four slots plus "More". */
  primary?: boolean;
  /** false hides it everywhere: tab rows, sidebar, More sheet and Home grid. */
  on?: boolean;
}

export const FEATURES: Feature[] = [
  { id: 'home', primary: true },
  { id: 'materials', group: 'learn' },
  { id: 'figures', on: process.env.NEXT_PUBLIC_AKILI_FIGURES === 'true' },
  { id: 'course', group: 'learn', primary: true },
  { id: 'study', group: 'learn' },
  { id: 'quiz', group: 'practise', primary: true },
  { id: 'exam', group: 'practise', primary: true },
  { id: 'flashcards', group: 'practise' },
  { id: 'ask', group: 'help' },
  { id: 'snap', group: 'help' },
  { id: 'group', group: 'help', on: process.env.NEXT_PUBLIC_EDVANCE_GROUPS !== 'false' },
  { id: 'plan', group: 'track' },
  { id: 'progress', group: 'track' },
  { id: 'analysis', group: 'track' },
  { id: 'research', group: 'track' },
];

export const PRIMARY_SLOTS = 4;
/** Old links and saved reminders that name a section that no longer exists. */
export const LEGACY_TABS: Record<string, FeatureId> = { help: 'ask' };

export const enabled = (list: Feature[] = FEATURES) => list.filter(f => f.on !== false);

/** A section id from a link or a saved task, mapped to one that exists now. null when it is not a section at all. */
export function resolveTab(id: string | null | undefined, list: Feature[] = FEATURES): FeatureId | null {
  if (!id) return null;
  const target = LEGACY_TABS[id] ?? id;
  return enabled(list).some(f => f.id === target) ? (target as FeatureId) : null;
}

export const primaryIds = (list: Feature[] = FEATURES): FeatureId[] => enabled(list).filter(f => f.primary).map(f => f.id).slice(0, PRIMARY_SLOTS);

export const GROUP_ORDER: GroupId[] = ['learn', 'practise', 'help', 'track'];
/** The Home grid: headings in a fixed order, tiles in list order, and a heading with no tiles is dropped (never an empty heading). */
export function homeGroups(list: Feature[] = FEATURES): Array<{ id: GroupId; tabs: FeatureId[] }> {
  return GROUP_ORDER.map(id => ({ id, tabs: enabled(list).filter(f => f.group === id).map(f => f.id) })).filter(g => g.tabs.length > 0);
}
