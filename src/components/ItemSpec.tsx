'use client';
import { useT } from '@/i18n/client';

// A product line's fabric and safety standard, shown under the product on the order pages. Nothing when neither is set.
export default function ItemSpec({ fabric, standard }: { fabric?: string | null; standard?: string | null }) {
  const t = useT();
  if (!fabric && !standard) return null;
  return (
    <p className="text-slate-500">
      {fabric ? <>{t('portal.order.fabric')} <span translate="no" className="text-slate-700 font-semibold">{fabric}</span></> : null}
      {fabric && standard ? ' · ' : null}
      {standard ? <>{t('portal.order.safetyStandard')} <span translate="no" className="text-slate-700 font-semibold">{standard}</span></> : null}
    </p>
  );
}
