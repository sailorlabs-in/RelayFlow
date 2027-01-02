/** One built-in colour theme; each has light and dark variables in global.css. */
export interface SchemaOption {
  id: string;
  name: string;
  lightName: string;
  darkName: string;
  /** Accent, second accent, dark background, light background. */
  colors: string[];
}

export const DEFAULT_THEME_SCHEMA = 'arctic_glass';

/**
 * The built-in themes, in display order. The ids match the
 * `data-theme-schema` selectors in global.css.
 */
export const THEME_SCHEMAS: SchemaOption[] = [
  {
    id: 'arctic_glass',
    name: 'Arctic Blue',
    lightName: 'Sky Blue / Frost White',
    darkName: 'Deep Navy / Cyan Glow',
    colors: ['#38BDF8', '#7DD3FC', '#0D1829', '#F8FBFF'],
  },
  {
    id: 'obsidian_cyan',
    name: 'Neon Cyan',
    lightName: 'Ocean Cyan / Cool Gray',
    darkName: 'Obsidian Dark / Neon Cyan',
    colors: ['#22D3EE', '#67E8F9', '#131318', '#F7FAFC'],
  },
  {
    id: 'midnight_emerald',
    name: 'Midnight Teal',
    lightName: 'Teal Mint / Clean White',
    darkName: 'Deep Teal / Jade Glow',
    colors: ['#2DD4BF', '#5EEAD4', '#0F2220', '#FCFCFB'],
  },
  {
    id: 'emerald',
    name: 'Forest Green',
    lightName: 'Fresh Green / Pure White',
    darkName: 'Deep Forest / Emerald Glow',
    colors: ['#10B981', '#34D399', '#131D18', '#ECFDF5'],
  },
  {
    id: 'tokyo_night',
    name: 'Tokyo Night',
    lightName: 'Day Blue / Soft Indigo',
    darkName: 'Storm Navy / Neon Lilac',
    colors: ['#7AA2F7', '#BB9AF7', '#1E2030', '#F6F7FB'],
  },
  {
    id: 'linear',
    name: 'Stellar Indigo',
    lightName: 'Clean Gray / Indigo',
    darkName: 'Space Dark / Electric Indigo',
    colors: ['#7B89FF', '#A78BFA', '#0E1018', '#FAFAFA'],
  },
  {
    id: 'violet',
    name: 'Deep Violet',
    lightName: 'Lavender / Pure White',
    darkName: 'Royal Violet / Deep Indigo',
    colors: ['#9E77ED', '#B794F4', '#181227', '#F4F0FF'],
  },
  {
    id: 'carbon_red',
    name: 'Carbon Red',
    lightName: 'Crimson / Pure White',
    darkName: 'Carbon Dark / Vivid Red',
    colors: ['#FF6B6B', '#FF8787', '#131213', '#FAFAFA'],
  },
  {
    id: 'graphite_orange',
    name: 'Graphite Amber',
    lightName: 'Warm Orange / Off-White',
    darkName: 'Graphite Dark / Amber Glow',
    colors: ['#FFB347', '#FFD08A', '#151413', '#FAFAFA'],
  },
  {
    id: 'coffee',
    name: 'Warm Coffee',
    lightName: 'Beige / Cocoa Brown',
    darkName: 'Dark Cocoa / Caramel Glow',
    colors: ['#C89F7B', '#E8B980', '#2A221D', '#FAF6F1'],
  },
  {
    id: 'golden',
    name: 'Golden Amber',
    lightName: 'Gold / Warm Cream',
    darkName: 'Dark Slate / Gold Accent',
    colors: ['#E9A319', '#FBBF24', '#1B1A16', '#F5F5F5'],
  },
  {
    id: 'matte_gold',
    name: 'Matte Gold',
    lightName: 'Luxury Gold / Pearl White',
    darkName: 'Obsidian Dark / Pure Gold',
    colors: ['#D4AF37', '#F4D03F', '#121110', '#FFFDF8'],
  },
];

export const isBuiltInThemeSchema = (id: string | null | undefined): boolean =>
  THEME_SCHEMAS.some((schema) => schema.id === id);
