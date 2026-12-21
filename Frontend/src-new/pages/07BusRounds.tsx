import { Screen } from '../components/Screen';
import { PrimaryButton, GhostButton } from '../components/Buttons';
import { OptionList } from '../components/OptionList';
import { ScheduleTimeline } from '../components/ScheduleTimeline';
import { formatBusRoundTime, INBOUND_ROUNDS, NO_BUS_ROUND, OUTBOUND_ROUNDS } from '../data/schedule';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { BusRound } from '../data/types';

export default function BusRoundsPage() {
  const { reg, update, next, back } = useReg();
  const { t, language } = useLanguage();
  const asOptions = (rounds: BusRound[], noBusLabel: string) => [...rounds.map((round) => ({
    id: round.id,
    label: formatBusRoundTime(round, language),
    sub: language === 'th' ? round.noteTh : round.noteEn,
  })), { id: NO_BUS_ROUND, label: noBusLabel }];
  const ready = !!reg.inboundId && !!reg.outboundId;

  return (
    <Screen title={t('busRoundsTitle')}>
      <div className="stack">
        <ScheduleTimeline />
        <section className="section">
          <h2>{t('inboundHeading')}</h2>
          <p className="muted small">{t('inboundHelp')}</p>
          <OptionList name="inbound" legend={t('inboundHeading')} value={reg.inboundId}
            onChange={(id) => update(id === NO_BUS_ROUND
              ? { inboundId: id, routeId: undefined, stopId: undefined }
              : { inboundId: id })} options={asOptions(INBOUND_ROUNDS, t('noInboundBus'))} />
        </section>
        <section className="section">
          <h2>{t('outboundHeading')}</h2>
          <OptionList name="outbound" legend={t('outboundHeading')} value={reg.outboundId}
            onChange={(id) => update({ outboundId: id })} options={asOptions(OUTBOUND_ROUNDS, t('noOutboundBus'))} />
        </section>
        <PrimaryButton disabled={!ready} onClick={() => next()}>{t('continue')}</PrimaryButton>
        <GhostButton onClick={back}>{t('back')}</GhostButton>
      </div>
    </Screen>
  );
}
