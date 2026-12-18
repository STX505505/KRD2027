import { useEffect, useMemo, useState } from 'react';
import { Screen } from '../components/Screen';
import { PrimaryButton } from '../components/Buttons';
import { OptionList } from '../components/OptionList';
import { APP_CONFIG } from '../config/appConfig';
import { pickupSlotById } from '../data/schedule';
import { getPickupAssignment, pickupAvailabilityFromQuotaSnapshot } from '../data/pickupRules';
import { getPickupQuotaId } from '../data/api';
import { useReg } from '../state/RegistrationContext';
import { useLanguage } from '../state/LanguageContext';

export default function PickupPage() {
  const { reg, update, next } = useReg();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState(false);
  const emp = reg.employee!;
  const availability = useMemo(() => pickupAvailabilityFromQuotaSnapshot(reg.quotaSnapshot), [reg.quotaSnapshot]);
  const assignment = useMemo(
    () => (emp.shift ? getPickupAssignment(emp.shift, availability, APP_CONFIG.pickupMode) : undefined),
    [emp.shift, availability],
  );
  const selectedOption = assignment?.kind === 'assigned'
    ? assignment.option
    : assignment?.kind === 'choose'
      ? assignment.options.find((option) => option.id === (pickupSlotById(reg.pickupRoundId ?? reg.pickupId)?.id ?? reg.pickupRoundId ?? reg.pickupId))
      : undefined;

  useEffect(() => {
    if (!assignment || assignment.kind === 'unavailable') {
      if (reg.pickupRoundId || reg.pickupId) update({ pickupRoundId: undefined, pickupId: undefined });
      return;
    }
    if (assignment.kind === 'assigned' && reg.pickupRoundId !== assignment.option.id) {
      update({ pickupRoundId: assignment.option.id, pickupId: undefined });
      return;
    }
    if (assignment.kind === 'choose' && reg.pickupRoundId) {
      const normalizedId = pickupSlotById(reg.pickupRoundId)?.id;
      const option = assignment.options.find((candidate) => candidate.id === normalizedId);
      if (!option?.available || normalizedId !== reg.pickupRoundId) update({ pickupRoundId: option?.available ? normalizedId : undefined, pickupId: undefined });
    }
  }, [assignment, reg.pickupId, reg.pickupRoundId, update]);

  const canContinue = assignment?.kind === 'assigned'
    ? true
    : assignment?.kind === 'choose'
      ? !!selectedOption?.available
      : false;

  const optionList = assignment?.kind === 'choose' ? assignment.options.map((option) => ({
    id: option.id,
    label: option.time,
    available: option.available,
  })) : [];

  async function continueToFood() {
    const pickupRoundId = assignment?.kind === 'assigned' ? assignment.option.id : selectedOption?.id;
    const selected = pickupRoundId ? pickupSlotById(pickupRoundId) : undefined;
    if (!selected || !pickupRoundId) return;
    setLoading(true);
    setLookupError(false);
    try {
      const pickupId = await getPickupQuotaId(selected.time, reg.accessToken);
      next({ pickupId, pickupRoundId });
    } catch {
      setLookupError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen title={t('pickupTitle')}>
      <div className="stack">
        {!emp.shift ? <p className="status status--warn" role="alert">{t('shiftUnavailable')}</p> : assignment?.kind === 'unavailable' ? (
          <p className="status status--warn" role="alert">{t('pickupUnavailable')}</p>
        ) : <>
        <h2>{assignment?.kind === 'assigned' ? t('pickupHeadingAssigned') : t('pickupHeadingChoose')}</h2>
        {assignment?.kind === 'assigned' ? (
          <>
            <article className="card">
              <small className="label">{t(`group_${assignment.group}`)}</small>
              <b className="big-value">{assignment.option.time}</b>
            </article>
          </>
        ) : (
          <>
            <p className="muted">{t('pickupGroupNote', { group: t(`group_${assignment?.group ?? 'C'}`) })}</p>
            <OptionList name="pickup" legend={t('pickupHeadingChoose')} value={selectedOption?.id}
              onChange={(id) => { update({ pickupRoundId: id, pickupId: undefined }); setLookupError(false); }}
              options={optionList} />
          </>
        )}
        </>}
        {lookupError && <p className="status status--error" role="alert">ไม่สามารถตรวจสอบรอบรับอาหารได้ กรุณาลองอีกครั้ง</p>}
        <PrimaryButton disabled={!canContinue} loading={loading} onClick={continueToFood}>{t('continue')}</PrimaryButton>
      </div>
    </Screen>
  );
}
