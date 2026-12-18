import type { ComponentType } from 'react';
import { VendorProvider, useVendor, type VScreen } from './VendorContext';
import VLogin from './pages/VLogin';
import VHome from './pages/VHome';
import VScan from './pages/VScan';
import VResult from './pages/VResult';
import VSearch from './pages/VSearch';
import VMenuStats from './pages/VMenuStats';
import '../styles/vendor.css';

const SCREENS: Record<VScreen, ComponentType> = { login: VLogin, home: VHome, scan: VScan, result: VResult, search: VSearch, menu: VMenuStats };

function VRouter() {
  const { screen, session } = useVendor();
  const Page = session ? SCREENS[screen] : VLogin; // guard: every screen except login needs a session
  return <Page key={screen} />;
}

/** Vendor portal root. Opened via #/vendor (see App.tsx). Uses the app's Language + Theme providers. */
export default function VendorApp() {
  return (
    <VendorProvider>
      <main className="v-app"><VRouter /></main>
    </VendorProvider>
  );
}
