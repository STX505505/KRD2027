// Field names are PLACEHOLDERS until the HR LDAP / backend contract is agreed.
export type Lang = 'th' | 'en';

/** Work group used for pickup-round rules. Values are mock until HR confirms the real codes. */
export type ShiftCode = 'A' | 'B' | 'C' | 'OFFICE' | 'CONTRACTOR';

export interface Employee {
  gid: string;
  name?: string;
  mail?: string;
  department?: string;
  team?: string;
  shift_type?: string;
  location?: string;
  role?: string;
  stxshiftcode?: string;
  manager_name?: string;
  /** Normalized shift derived from the LDAP stxshiftcode. */
  shift?: ShiftCode;
  /** Used only when APP_CONFIG.pickupMode === 'assigned'. */
  assignedPickupId?: string;
}

export interface Option {
  id: string;
  label: string;
  labelTh?: string;
  sub?: string;
  subTh?: string;
  available?: boolean;
  /** Optional right-hand badge text (already translated). */
  badge?: string;
  badgeTone?: 'ok' | 'low' | 'off';
}

export type PhotoConsent = 'yes' | 'no';
export type TravelMode = 'not_traveling' | 'car' | 'motorbike' | 'friend' | 'bus' | 'walk';
export type RegistrationStatus = 'not_registered' | 'registered' | 'declined';
export type CouponAvailabilityStatus = 'not_open' | 'ready' | 'used';
export interface CouponStatuses {
  main?: CouponAvailabilityStatus;
  fill?: CouponAvailabilityStatus;
  crisp?: CouponAvailabilityStatus;
  game?: CouponAvailabilityStatus;
}
export interface CouponRedeemedAt {
  main?: string;
  fill?: string;
  crisp?: string;
  game?: string;
}

export interface BusStop {
  id: string;
  order: number;
  name: string;
  /** Normalised search terms used by the route picker. */
  keywords: string[];
}

export interface BusRoute {
  id: string;
  group: 'OFFICE' | 'SHIFT';
  code: string;
  name: string;
  keywords: string[];
  stops: BusStop[];
}

export interface BusRound {
  id: string;
  time: string;
  noteTh: string;
  noteEn: string;
  /** Optional short date suffix shown alongside `time` (e.g. next-day rounds). */
  dateTagTh?: string;
  dateTagEn?: string;
  /** Next-day rounds are excluded from the 14:00–22:00 event-day concert timeline. */
  nextDay?: boolean;
}

export type Course = 'main' | 'side' | 'dessert';

export interface MenuItem {
  id: string;
  /** Shared capacity-pool ID; members of the same pool share one remaining count. */
  quotaPoolId?: string;
  quotaPoolNameTh?: string;
  quotaPoolNameEn?: string;
  nameTh: string;
  nameEn?: string;
  detailTh?: string;
  quota: number;
  remaining: number;
}

export interface FoodSet {
  id: string;
  name: string;
  main?: string;
  side?: string;
  dessert?: string;
  quota: number;
  remaining: number;
}

export interface Vendor {
  id: string;
  name: string;
  setName: string;
  image?: string;
  menuImage?: string;
  quota: number;
  remaining: number;
  menus: Record<Course, MenuItem[]>;
  foodSets: FoodSet[];
}

export type PickupGroup = 'OFFICE' | 'C' | 'AB';
export interface PickupSlot {
  id: string;
  group: PickupGroup;
  time: string;
}

export interface Registration {
  reservationId?: string | number;
  employee?: Employee;
  /** Original authenticated directory values retained for the reservation snapshot. */
  employeeSnapshot?: Record<string, string | undefined>;
  registrationStatus?: RegistrationStatus;
  photoConsent?: PhotoConsent;
  travel?: TravelMode;
  inboundId?: string;
  routeId?: string;
  stopId?: string;
  outboundId?: string;
  vendorId?: string;
  vendorNameSnapshot?: string;
  vendorSetNameSnapshot?: string;
  foodSetId?: string;
  foodSetNameSnapshot?: string;
  mainNameSnapshot?: string;
  sideNameSnapshot?: string;
  dessertNameSnapshot?: string;
  pickupId?: string;
  pickupNameSnapshot?: string;
  couponCode?: string;
  qrToken?: string;
  confirmedAt?: string;
  /** Raw quota response fetched after authentication; mapped to menu UI when API schema is confirmed. */
  quotaSnapshot?: unknown;
  /** Short-lived access token held in app memory for authenticated quota lookups. */
  accessToken?: string;
  /** Snack and activity coupon states returned by the reservation API. */
  couponStatuses?: CouponStatuses;
  /** ISO timestamps for redeemed coupons returned by the reservation API. */
  couponRedeemedAt?: CouponRedeemedAt;
  /** Internal group-specific pickup slot code; pickupId stores the API quota ID. */
  pickupRoundId?: string;
  /** Availability returned for the selected restaurant and pickup round. */
  servingRoundQuotaSnapshot?: unknown;
}

export interface LoginResult {
  employee: Employee;
  employeeSnapshot?: Record<string, string | undefined>;
  registrationStatus: RegistrationStatus;
  registration?: Pick<Registration, 'reservationId' | 'travel' | 'routeId' | 'stopId' | 'inboundId' | 'outboundId' | 'vendorId' | 'vendorNameSnapshot' | 'vendorSetNameSnapshot' | 'foodSetId' | 'foodSetNameSnapshot' | 'mainNameSnapshot' | 'sideNameSnapshot' | 'dessertNameSnapshot' | 'pickupId' | 'pickupNameSnapshot' | 'pickupRoundId' | 'photoConsent' | 'couponStatuses' | 'couponRedeemedAt' | 'qrToken' | 'confirmedAt'>;
  quotaSnapshot?: unknown;
  accessToken?: string;
}
