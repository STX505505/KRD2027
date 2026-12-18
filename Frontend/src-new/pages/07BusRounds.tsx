import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Screen } from '../components/Screen';
import { PrimaryButton, GhostButton } from '../components/Buttons';
import { OptionList } from '../components/OptionList';
import { INBOUND_ROUNDS, NO_BUS_ROUND, OUTBOUND_ROUNDS } from '../data/schedule';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';
import type { BusRound } from '../data/types';
import scheduleMusic from '../assets/vendors/schedule2.png';

export default function BusRoundsPage() {
  const { reg, update, next, back } = useReg();
  const { t, language } = useLanguage();
  const [zoom, setZoom] = useState(false);
  const asOptions = (rounds: BusRound[], noBusLabel: string) => [...rounds.map((round) => ({
    id: round.id,
    label: round.time,
    sub: language === 'th' ? round.noteTh : round.noteEn,
  })), { id: NO_BUS_ROUND, label: noBusLabel }];
  const ready = !!reg.inboundId && !!reg.outboundId;

  useEffect(() => {
    if (!zoom) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setZoom(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [zoom]);

  return (
    <Screen title={t('busRoundsTitle')}>
      <div className="stack">
        <button type="button" className="bus-rounds__timeline-button" onClick={() => setZoom(true)} aria-haspopup="dialog">
          <img className="bus-rounds__timeline" src={scheduleMusic} alt={t('busTimelineAlt')} />
          <small className="muted">{t('tapToZoom')}</small>
        </button>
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
      {zoom && createPortal(
        <div className="bus-rounds-zoom" onClick={() => setZoom(false)}>
          <section className="bus-rounds-zoom__content" role="dialog" aria-modal="true" aria-label={t('busTimelineAlt')} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="bus-rounds-zoom__close" onClick={() => setZoom(false)} aria-label={t('back')}>×</button>
            <div className="bus-rounds-zoom__viewport">
              <img
                className="bus-rounds-zoom__image"
                src={scheduleMusic}
                alt={t('busTimelineAlt')}
              />
            </div>
          </section>
        </div>,
        document.body,
      )}
    </Screen>
  );
}
