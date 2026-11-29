'use client';

import { 
  Package, 
  FileText, 
  ShieldCheck, 
  ArrowUpRight 
} from 'lucide-react';

import { useEffect, useState } from 'react';
import { getMyOrders, getCurrentCustomer, OrderData } from '@/lib/storage';
import { supabaseBrowser } from '@/lib/supabase-browser';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useT, useLocale } from '@/i18n/client';
import { formatNumber } from '@/lib/format';


export default function ClientPortalHome() {
  const t = useT(), locale = useLocale();
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [docCount, setDocCount] = useState(0);

  useEffect(() => {
    const loadData = async () => {
      const [myOrders, customer] = await Promise.all([getMyOrders(), getCurrentCustomer()]);
      setOrders(myOrders);
      setCompanyName(customer?.company_name || '');
      // Real number of documents RIVIX has uploaded for this customer (row security limits it to their own).
      const { count } = await supabaseBrowser.from('documents').select('id', { count: 'exact', head: true });
      setDocCount(count || 0);
    };
    loadData();
  }, []);


  const stats = [
    { label: t('portal.home.totalOrders'), value: formatNumber(orders.length, locale), icon: FileText, color: 'text-rivix' },
    { label: t('portal.home.documents'), value: formatNumber(docCount, locale), icon: ShieldCheck, color: 'text-emerald-600' },
  ];


  return (
    <div className="space-y-6 lg:space-y-8">
      <div className="bg-gradient-to-r from-rivix to-rivix-dark rounded-2xl lg:rounded-3xl p-6 lg:p-10 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col items-start gap-3 lg:gap-4">
          <div className="bg-white/20 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest backdrop-blur-sm">
            {t('portal.home.badge')}
          </div>
          <h1 className="text-2xl lg:text-4xl font-bold tracking-tight">{companyName ? <>{t('portal.home.welcome')}, <span translate="no">{companyName}</span></> : t('portal.home.welcome')}</h1>
          <p className="text-white/80 max-w-lg mb-2 lg:mb-4 text-sm lg:text-base">
            {orders.length > 0
              ? t('portal.home.upToDate', { count: orders.length })
              : t('portal.home.noOrders')}
          </p>
          <Link href="/portal/orders" className="bg-white text-rivix px-6 py-3 rounded-xl font-bold text-sm hover:bg-white/90 active:scale-95 transition-all shadow-lg flex items-center gap-2">
            {t('portal.home.viewAllOrders')}
            <ArrowUpRight size={18} />
          </Link>
        </div>
        
        {/* Abstract background shapes */}
        <div className="absolute -right-20 -bottom-20 w-40 h-40 lg:w-80 lg:h-80 bg-white/10 rounded-full blur-3xl" />
        <div className="absolute right-20 top-0 w-20 h-20 lg:w-40 lg:h-40 bg-white/20 rounded-full blur-2xl" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-8">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-white p-6 lg:p-8 rounded-2xl shadow-sm border border-slate-100 group hover:border-rivix/20 transition-all">
            <div className={`p-3 lg:p-4 rounded-xl inline-block mb-4 lg:mb-6 bg-slate-50 group-hover:bg-rivix/5 transition-colors`}>
              <stat.icon className={cn(stat.color, "w-6 h-6 lg:w-7 lg:h-7")} />

            </div>
            <p className="text-[10px] lg:text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">{stat.label}</p>
            <p className="text-2xl lg:text-3xl font-extrabold text-slate-900">{stat.value}</p>
          </div>
        ))}
      </div>


      <div className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-5 sm:p-8 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">{t('portal.home.recentOrders')}</h3>
          <Link href="/portal/orders" className="text-sm font-bold text-rivix hover:text-rivix-dark transition-colors">{t('portal.home.viewHistory')}</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50/50">
              <tr>
                <th className="px-4 sm:px-8 py-5 text-xs font-bold text-slate-400 uppercase tracking-widest">{t('portal.common.orderNo')}</th>
                <th className="px-4 sm:px-8 py-5 text-xs font-bold text-slate-400 uppercase tracking-widest">{t('portal.common.product')}</th>
                <th className="px-4 sm:px-8 py-5 text-xs font-bold text-slate-400 uppercase tracking-widest">{t('portal.common.quantity')}</th>
                <th className="px-4 sm:px-8 py-5 text-xs font-bold text-slate-400 uppercase tracking-widest"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 sm:px-8 py-10 text-center text-sm text-slate-400">{t('portal.common.noOrdersYet')}</td>
                </tr>
              )}
              {orders.slice(0, 5).map((order) => (
                <tr key={order.id} className="hover:bg-slate-50/50 transition-colors group">
                  <td translate="no" className="px-4 sm:px-8 py-6 font-bold text-slate-700 whitespace-nowrap">{order.batch_number}</td>
                  <td translate="no" className="px-4 sm:px-8 py-6 text-slate-600 font-medium min-w-[200px]">{order.product_name}</td>
                  <td className="px-4 sm:px-8 py-6 text-slate-600 font-medium whitespace-nowrap">{t('portal.common.units', { count: Number(order.quantity) || 0 })}</td>
                  <td className="px-4 sm:px-8 py-6 text-right">
                    <Link href={`/portal/orders/${order.batch_number}`} className="text-xs font-bold text-slate-400 group-hover:text-rivix transition-colors whitespace-nowrap">{t('portal.common.details')}</Link>
                  </td>
                </tr>

              ))}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
}

