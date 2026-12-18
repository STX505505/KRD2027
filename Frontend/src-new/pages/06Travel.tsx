import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { OptionList } from '../components/OptionList';
import { TravelInfo } from '../components/TravelInfo';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { TravelMode } from '../data/types';

const MODES: TravelMode[] = ['not_traveling', 'car', 'motorbike', 'friend', 'bus', 'walk'];

export default function TravelPage() {
  const { reg, update, next } = useReg();
  const { t } = useLanguage();
  const choose = (m: TravelMode) =>
    update(m === 'bus' ? { travel: m } : { travel: m, inboundId: undefined, routeId: undefined, stopId: undefined, outboundId: undefined });
  return (
    <Screen title={t('travelTitle')}>
      <div className="stack">
        <TravelInfo />
        <h2 className="travel-question">{t('travelQuestion')}</h2>
        <p className="travel-parking-note small">{t('travelParkingNote')}</p>
        <OptionList name="travel" legend={t('travelQuestion')} value={reg.travel}
          onChange={(v) => choose(v as TravelMode)}
          options={MODES.map((m) => ({
            id: m,
            label: t(`travel_${m}`),
            sub: m === 'car' ? t('travel_car_driver')
              : m === 'motorbike' ? t('travel_rider')
                : m === 'friend' ? t('travel_carpool_note')
                  : m === 'bus' ? t('travelBusSub') : undefined,
          }))} />
        <PrimaryButton disabled={!reg.travel} onClick={() => next()}>{t('continue')}</PrimaryButton>
      </div>
    </Screen>
  );
}
