import type { Employee } from '../data/types';
import { useLanguage } from '../state/LanguageContext';
import seagateEmblem from '../../Seagate-emblem.png';

export function EmployeeCard({ e }: { e: Employee }) {
  const { t } = useLanguage();
  return (
    <article className="card emp" aria-live="polite">
      <div className="emp__head">
          <img className="avatar" src={seagateEmblem} alt="" aria-hidden="true" />
          <div>
            <small className="label">{t('recordFound')}</small>
          <b className="emp__name">{e.name ?? e.gid}</b>
        </div>
      </div>
      <dl className="kv">
        <div><dt>GID</dt><dd>{e.gid}</dd></div>
        {e.department && <div><dt>{t('department')}</dt><dd>{e.department}</dd></div>}
        {e.team && <div><dt>{t('team')}</dt><dd>{e.team}</dd></div>}
        {e.role && <div><dt>{t('role')}</dt><dd>{e.role}</dd></div>}
        {e.location && <div><dt>{t('location')}</dt><dd>{e.location}</dd></div>}
        {e.stxshiftcode && <div><dt>{t('stxshiftcode')}</dt><dd>{e.stxshiftcode}</dd></div>}
        {e.manager_name && <div><dt>{t('manager')}</dt><dd>{e.manager_name}</dd></div>}
      </dl>
    </article>
  );
}
