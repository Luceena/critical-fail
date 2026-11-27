import {
  Axe,
  BookOpen,
  Compass,
  Crosshair,
  Flame,
  Gavel,
  Hammer,
  HandFist,
  Leaf,
  Music,
  Shield,
  Slice,
  Sparkles,
  Sun,
  Sword,
  Swords,
  VenetianMask,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import type { CharacterClassKey, WeaponCategory } from "@/types";

export interface ClassVisualTheme {
  icon: LucideIcon;
  badgeClass: string;
  labelPtBr: string;
}

/**
 * Mapeamento visual centralizado de classes e categorias de armas.
 * Mantém ícones e cores desacoplados dos dados de ficha para futura troca de tema/assets.
 */
export const CLASS_VISUAL_MAP: Readonly<
  Record<CharacterClassKey, ClassVisualTheme>
> = {
  fighter: {
    icon: Swords,
    badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    labelPtBr: "Guerreiro",
  },
  wizard: {
    icon: WandSparkles,
    badgeClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
    labelPtBr: "Mago",
  },
  rogue: {
    icon: VenetianMask,
    badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    labelPtBr: "Ladino",
  },
  cleric: {
    icon: Sun,
    badgeClass: "border-yellow-400/40 bg-yellow-500/15 text-yellow-200",
    labelPtBr: "Clérigo",
  },
  paladin: {
    icon: Shield,
    badgeClass: "border-amber-400/40 bg-amber-400/15 text-amber-200",
    labelPtBr: "Paladino",
  },
  ranger: {
    icon: Compass,
    badgeClass: "border-teal-500/40 bg-teal-500/15 text-teal-300",
    labelPtBr: "Guardião",
  },
  barbarian: {
    icon: Axe,
    badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
    labelPtBr: "Bárbaro",
  },
  bard: {
    icon: Music,
    badgeClass: "border-pink-500/40 bg-pink-500/15 text-pink-300",
    labelPtBr: "Bardo",
  },
  druid: {
    icon: Leaf,
    badgeClass: "border-lime-500/40 bg-lime-500/15 text-lime-300",
    labelPtBr: "Druida",
  },
  monk: {
    icon: HandFist,
    badgeClass: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    labelPtBr: "Monge",
  },
  sorcerer: {
    icon: Flame,
    badgeClass: "border-orange-500/40 bg-orange-500/15 text-orange-300",
    labelPtBr: "Feiticeiro",
  },
  warlock: {
    icon: Sparkles,
    badgeClass: "border-purple-500/40 bg-purple-500/15 text-purple-300",
    labelPtBr: "Bruxo",
  },
  other: {
    icon: BookOpen,
    badgeClass: "border-slate-600 bg-slate-800 text-slate-300",
    labelPtBr: "Aventureiro",
  },
};

export const WEAPON_CATEGORY_ICON: Readonly<
  Record<WeaponCategory, LucideIcon>
> = {
  sword: Sword,
  axe: Axe,
  hammer: Hammer,
  mace: Gavel,
  dagger: Slice,
  bow: Crosshair,
  staff: WandSparkles,
  other: Swords,
};

export const WEAPON_CATEGORY_LABELS_PT_BR: Readonly<
  Record<WeaponCategory, string>
> = {
  sword: "Espada",
  axe: "Machado",
  hammer: "Martelo / Malho",
  mace: "Maça",
  dagger: "Adaga / Leve",
  bow: "Arco / Besta",
  staff: "Cajado",
  other: "Outra Arma",
};
