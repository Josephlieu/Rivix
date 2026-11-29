'use client';

import { useEffect, useState } from 'react';
import { Mail, Phone, UserX } from 'lucide-react';
import { getMyRep, AssignedRep } from '@/lib/storage';
import { useT } from '@/i18n/client';

export default function RepWidget() {
  const t = useT();
  const [rep, setRep] = useState<AssignedRep | null>(null);

  useEffect(() => {
    getMyRep().then(setRep);
  }, []);

  if (!rep) {
    return (
      <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100">
        <p className="text-[10px] font-bold text-rivix uppercase tracking-widest mb-3">{t('nav.yourRep')}</p>

        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 border border-slate-200">
            <UserX size={18} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">{t('nav.repNotAssigned')}</h4>
            <p className="text-[11px] text-slate-500 font-medium">{t('nav.repHandledDirectly')}</p>
          </div>
        </div>

        <a
          href="mailto:info@rivix.ca"
          className="flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-rivix transition-colors"
        >
          <Mail size={14} className="text-slate-400" />
          {t('nav.contactSupport', { email: 'info@rivix.ca' })}
        </a>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100">
      <p className="text-[10px] font-bold text-rivix uppercase tracking-widest mb-3">{t('nav.yourRep')}</p>

      <div className="flex items-center gap-3 mb-4">
        <div className="relative">
          <div className="w-10 h-10 rounded-full bg-rivix/10 flex items-center justify-center text-rivix font-bold overflow-hidden border border-slate-200">
            {rep.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
          </div>
          <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 border-2 border-white rounded-full"></div>
        </div>
        <div>
          <h4 translate="no" className="text-sm font-bold text-slate-900">{rep.name}</h4>
          {rep.title && <p translate="no" className="text-[11px] text-slate-500 font-medium">{rep.title}</p>}
        </div>
      </div>

      <div className="space-y-2">
        <a href={`mailto:${rep.email}`} className="flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-rivix transition-colors">
          <Mail size={14} className="text-slate-400" />
          {rep.email}
        </a>
        {rep.phone && (
          <a href={`tel:${rep.phone.replace(/[^+\d]/g, '')}`} className="flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-rivix transition-colors">
            <Phone size={14} className="text-slate-400" />
            {rep.phone}
          </a>
        )}
      </div>
    </div>
  );
}
