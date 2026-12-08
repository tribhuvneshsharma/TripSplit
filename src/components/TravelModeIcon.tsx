import {
  BedDouble,
  Bike,
  Bus,
  Car,
  Compass,
  Footprints,
  MoreHorizontal,
  Plane,
  ShoppingBag,
  TrainFront,
  Utensils,
} from 'lucide-react';
import type { ExpenseCategory, TravelMode } from '@/lib/tripsplit/types';

export const TRAVEL_MODE_META: Record<
  TravelMode,
  { label: string; shortLabel: string; color: string; bg: string; dashArray?: string }
> = {
  car: { label: 'Car / Cab', shortLabel: 'Cab', color: '#0f766e', bg: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30' },
  bus: { label: 'Bus', shortLabel: 'Bus', color: '#7c3aed', bg: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  train: { label: 'Train', shortLabel: 'Train', color: '#2563eb', bg: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  flight: { label: 'Flight', shortLabel: 'Flight', color: '#d97706', bg: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30', dashArray: '8 6' },
  bike: { label: 'Bike / Scooter', shortLabel: 'Bike', color: '#059669', bg: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  walking: { label: 'Walking', shortLabel: 'Walk', color: '#e11d48', bg: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30', dashArray: '3 5' },
};

export const TRAVEL_MODES: TravelMode[] = ['car', 'bus', 'train', 'flight', 'bike', 'walking'];

export function TravelModeGlyph({ mode, className = 'w-4 h-4' }: { mode: TravelMode; className?: string }) {
  switch (mode) {
    case 'car':
      return <Car className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'train':
      return <TrainFront className={className} />;
    case 'flight':
      return <Plane className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'walking':
      return <Footprints className={className} />;
  }
}

export const CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; color: string; badgeClass: string }
> = {
  stay: { label: 'Stay', color: '#0f766e', badgeClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/30' },
  food: { label: 'Food', color: '#d97706', badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  transport: { label: 'Transport', color: '#2563eb', badgeClass: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  activities: { label: 'Activities', color: '#7c3aed', badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  shopping: { label: 'Shopping', color: '#e11d48', badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30' },
  other: { label: 'Other', color: '#64748b', badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/30' },
};

export function CategoryGlyph({ category, className = 'w-4 h-4' }: { category: ExpenseCategory; className?: string }) {
  switch (category) {
    case 'stay':
      return <BedDouble className={className} />;
    case 'food':
      return <Utensils className={className} />;
    case 'transport':
      return <Car className={className} />;
    case 'activities':
      return <Compass className={className} />;
    case 'shopping':
      return <ShoppingBag className={className} />;
    case 'other':
      return <MoreHorizontal className={className} />;
  }
}
