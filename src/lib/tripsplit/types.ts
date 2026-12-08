export type TravelMode = 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walking';

export type ExpenseCategory =
  | 'stay'
  | 'food'
  | 'transport'
  | 'activities'
  | 'shopping'
  | 'other';

export type SplitType = 'equal' | 'exact';
export type TripStatus = 'planning' | 'active' | 'closed';
export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'left';
export type StopKind = 'origin' | 'stop' | 'destination';

export interface StopAiGuide {
  estimatedTravelFromPrev?: string;
  bestTimeToVisit?: string;
  placesToVisit: { name: string; highlight: string }[];
  localFood: { dish: string; note: string }[];
  budgetTip: string;
  source: 'gemini' | 'curated-fallback';
  generatedAt: string;
}

export interface Trip {
  id: string;
  join_code: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  base_currency: string;
  status: TripStatus;
  closed_at: string | null;
  route_version: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface TripMember {
  id: string;
  trip_id: string;
  name: string;
  role: MemberRole;
  status: MemberStatus;
  avatar_color: string;
  joined_at: string;
  joined_date: string; // YYYY-MM-DD
  left_at: string | null;
  left_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface RouteStop {
  id: string;
  trip_id: string;
  order_index: number;
  name: string;
  stop_kind: StopKind;
  mode_to_next: TravelMode | null;
  arrival_at: string | null;
  departure_at: string | null;
  duration_hours: number | null;
  notes: string;
  lat: number | null;
  lng: number | null;
  ai_guide: StopAiGuide | null;
  version: number;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  trip_id: string;
  title: string;
  amount_minor: number;
  currency: string;
  original_amount_minor: number | null;
  original_currency: string | null;
  fx_rate: number | null;
  category: ExpenseCategory;
  expense_date: string; // YYYY-MM-DD
  expense_time: string | null;
  expense_at: string;
  paid_by_member_id: string;
  split_type: SplitType;
  is_upfront_fixed: boolean;
  stop_id: string | null;
  notes: string;
  created_by_member_id: string | null;
  version: number;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseSplit {
  id: string;
  expense_id: string;
  trip_id: string;
  member_id: string;
  share_minor: number;
  is_admin_override: boolean;
  is_active?: boolean;
  created_at: string;
}

export interface SettlementPayment {
  id: string;
  trip_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_minor: number;
  is_settled: boolean;
  settled_at: string | null;
  created_at: string;
}

export interface TripActivity {
  id: string;
  trip_id: string;
  actor_member_id: string | null;
  actor_name: string;
  action: string;
  summary: string;
  created_at: string;
}

export interface TripSnapshot {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  settlements: SettlementPayment[];
  activity: TripActivity[];
}
