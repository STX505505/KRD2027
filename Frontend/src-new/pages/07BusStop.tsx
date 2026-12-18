import { Screen } from '../components/Screen';
import { PrimaryButton, GhostButton } from '../components/Buttons';
import { OptionList } from '../components/OptionList';
import { routeById } from '../data/busRoutes';
import stopPickupTimes from '../data/busStopTimes.json';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

type StopPickupTimes = Partial<Record<'morning06' | 'round1345' | 'round1430' | 'round1600', string>>;
const STOP_PICKUP_TIMES = stopPickupTimes as Record<string, Record<string, StopPickupTimes>>;
const ROUND_TIME_FIELDS: Record<string, keyof StopPickupTimes> = {
  'in-0445': 'morning06',
  'in-1345': 'round1345',
  'in-1430': 'round1430',
  'in-1600': 'round1600',
};

export default function BusStopPage() {
  const { reg, update, next, back } = useReg();
  const { t } = useLanguage();
  const route = routeById(reg.routeId);
  const roundField = reg.inboundId ? ROUND_TIME_FIELDS[reg.inboundId] : undefined;
  const routeTimes = route ? STOP_PICKUP_TIMES[route.code.replace(/\s+/g, '')] : undefined;

  return (
    <Screen title={t('stopHeading')}>
      <div className="stack">
        {route && <p className="bus-stop-route">{route.code} · {route.name}</p>}
        {route ? (
          <OptionList name="stop" legend={t('stopHeading')} hideLegend={false} value={reg.stopId}
            onChange={(id) => update({ stopId: id })}
            options={route.stops.map((stop) => {
              const time = roundField ? routeTimes?.[stop.id]?.[roundField] : undefined;
              const sub = reg.inboundId === 'in-0700'
                ? undefined
                : time ? t('busStopArrivalTime', { time }) : t('busStopTimeUnavailable');
              return { id: stop.id, label: stop.name, sub };
            })} />
        ) : <p className="status status--error" role="alert">{t('routeNoResult')}</p>}
        <PrimaryButton disabled={!route || !reg.stopId} onClick={() => next()}>{t('continue')}</PrimaryButton>
        <GhostButton onClick={back}>{t('back')}</GhostButton>
      </div>
    </Screen>
  );
}
