import { useEffect, useState, type ComponentType } from 'react';
import { RegistrationProvider, useReg, type Step } from './state/RegistrationContext';
import { LanguageProvider } from './state/LanguageContext';
import { ThemeProvider } from './state/ThemeContext';
import { StageBackdrop } from './components/StageBackdrop';
import Welcome from './pages/01Welcome';
import GidEntry from './pages/02GidEntry';
import EmployeeInfo from './pages/03EmployeeInfo';
import ConsentPage from './pages/04Consent';
import DeclinedPage from './pages/05Declined';
import TravelPage from './pages/06Travel';
import BusPage from './pages/07Bus';
import BusRoundsPage from './pages/07BusRounds';
import BusStopPage from './pages/07BusStop';
import VendorPage from './pages/08Vendor';
import FoodPage from './pages/09Food';
import PickupPage from './pages/10Pickup';
import ReviewPage from './pages/11Review';
import ConfirmPage from './pages/12Confirm';
import CouponPage from './pages/13Coupon';
import MyCouponPage from './pages/MyCoupon';
import VendorApp from './vendor/VendorApp';

const PAGES: Record<Step, ComponentType> = {
  welcome: Welcome, gid: GidEntry, employee: EmployeeInfo, myCoupon: MyCouponPage, declined: DeclinedPage, consent: ConsentPage,
  travel: TravelPage, bus: BusPage, busRounds: BusRoundsPage, busStop: BusStopPage, vendor: VendorPage, food: FoodPage, pickup: PickupPage,
  review: ReviewPage, confirm: ConfirmPage, coupon: CouponPage,
};

function Router() {
  const { step } = useReg();
  const Page = PAGES[step];
  return <Page key={step} />;
}

function useIsVendor() {
  const check = () => window.location.hash.startsWith('#/vendor');
  const [v, setV] = useState(check);
  useEffect(() => {
    const f = () => setV(check());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return v;
}

export default function App() {
  const isVendor = useIsVendor();
  if (isVendor) {
    return (
      <ThemeProvider>
        <LanguageProvider>
          <StageBackdrop />
          <VendorApp />
        </LanguageProvider>
      </ThemeProvider>
    );
  }
  return (
    <ThemeProvider>
      <LanguageProvider>
        <RegistrationProvider>
          <StageBackdrop />
          <main className="app">
            <Router />
          </main>
        </RegistrationProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
