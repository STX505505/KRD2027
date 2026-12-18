import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { RouteCombobox } from '../components/RouteCombobox';
import { routeById } from '../data/busRoutes';
import stopPickupTimes from '../data/busStopTimes.json';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

type StopPickupTimes = Partial<Record<'morning06' | 'round1345' | 'round1430' | 'round1600', string>>;
const STOP_PICKUP_TIMES = stopPickupTimes as Record<string, Record<string, StopPickupTimes>>;

export default function BusPage() {
  const { reg, update, next } = useReg();
  const { t, language } = useLanguage();
  const route = routeById(reg.routeId);
  const ready = !!route;

  return (
      <Screen title={t('routeHeading')}>
      <div className="stack">
        {/* Choose the route before choosing a stop. */}
        <section className="section">
          <h2>{t('routeHeading')}</h2>
          <p className="muted small">{t('routeHelp')}</p>
          <p className="bus-route-notice">{t('routeNotice')}</p>
          <RouteCombobox routeId={reg.routeId} stopId={reg.stopId} includeStops={false}
            onChange={(routeId) => update({ routeId, stopId: undefined })} />
        </section>

        <div className="bus-page__actions">
          <PrimaryButton disabled={!ready} onClick={() => next()}>{t('continue')}</PrimaryButton>
        </div>
      </div>
    </Screen>
  );
}
