import travelInfoImage from '../assets/vendors/Map-Recognition-Day-2027.webp';

/**
 * Feature switches. Change here (or wire to env/remote config later).
 *
 * pickupMode:
 *  - 'assigned' (ก) the system assigns the pickup round from the employee's shift
 *  - 'choose'   (ข) the employee chooses from the rounds of their own group
 *
 * travelInfoImage:
 *  Parking layout + shuttle info image shown on the Travel page.
 *  Leave undefined to show the placeholder card until the image is provided.
 */
export const APP_CONFIG: { pickupMode: 'assigned' | 'choose'; travelInfoImage?: string; contactChannel: string } = {
  pickupMode: 'choose',
  travelInfoImage,
  contactChannel: 'HR / Event team',
};
