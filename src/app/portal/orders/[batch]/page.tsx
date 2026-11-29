'use client';

import {
  ArrowLeft, 
  Download, 
  Package, 
  MapPin, 
  Calendar, 
  CheckCircle2, 
  ShieldCheck,
  RotateCw,
  FileDown,
  Eye,
  X
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getMyOrders, getCurrentCustomer } from '@/lib/storage';
import { supabaseBrowser } from '@/lib/supabase-browser';
import OrderHeading from '@/components/OrderHeading';
import SizeBreakdown from '@/components/SizeBreakdown';
import ItemSpec from '@/components/ItemSpec';
import DocumentList from '@/components/DocumentList';
import RequestDocument from './RequestDocument';
import OrderRequestForm from '@/components/OrderRequestForm';
import { DOCUMENT_COLUMNS, type DocumentRow } from '@/lib/documents';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { useT, useLocale } from '@/i18n/client';
import { useStatusLabel } from '@/components/OrderStatusBadge';

export default function OrderDetailPage({ params }: { params: Promise<{ batch: string }> }) {
  const t = useT(), locale = useLocale(), statusLabel = useStatusLabel();
  const [order, setOrder] = useState<any>(null);
  const [companyName, setCompanyName] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [reordering, setReordering] = useState(false);


  useEffect(() => {
    const loadData = async () => {
      const { batch } = await params;
      const [myOrders, customer] = await Promise.all([getMyOrders(), getCurrentCustomer()]);
      setCompanyName(customer?.company_name || '');
      const found = myOrders.find(o => o.batch_number === batch);

      if (found) {
        // Both are protected by row security: a customer only ever gets their own
        // order's items and the timeline entries admin marked customer-visible.
        // Named columns only (never select('*')): order_events.created_by and documents.uploaded_by are staff, left out.
        // Unused: order_items.created_at, order_events.customer_visible (row security already filters on it).
        const [{ data: its }, { data: evs }, { data: dcs }] = await Promise.all([
          supabaseBrowser.from('order_items').select('id, order_id, product_name, quantity, sizing, branding, position, size_breakdown, fabric, safety_standard').eq('order_id', found.id).order('position'),
          supabaseBrowser.from('order_events').select('id, order_id, status, note, created_at').eq('order_id', found.id).order('created_at', { ascending: false }),
          supabaseBrowser.from('documents').select(DOCUMENT_COLUMNS).eq('order_id', found.id).order('created_at', { ascending: false }),
        ]);
        setDocs((dcs as DocumentRow[]) || []);
        setItems(its || []);
        setEvents(evs || []);
        setOrder({
          ...found,
        });
      } else {
        // Not one of this customer's orders — either it doesn't exist,
        // or it belongs to someone else. Either way, don't show it.
        setNotFound(true);
      }
    };
    loadData();
  }, [params]);



  if (notFound) {
    return (
      <div className="p-20 text-center space-y-4">
        <p className="text-slate-400 font-bold uppercase tracking-widest">{t('portal.order.notFound')}</p>
        <Link href="/portal/orders" className="inline-flex items-center gap-2 text-sm font-bold text-rivix hover:text-rivix-dark transition-colors">
          <ArrowLeft size={16} />
          {t('portal.order.back')}
        </Link>
      </div>
    );
  }

  if (!order) return <div className="p-20 text-center animate-pulse text-slate-400 font-bold uppercase tracking-widest">{t('portal.order.loading')}</div>;

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-12">
      <Link href="/portal/orders" className="inline-flex items-center gap-2 text-sm font-bold text-slate-400 hover:text-rivix transition-colors">
        <ArrowLeft size={16} />
        {t('portal.order.back')}
      </Link>

      <div className="flex flex-col lg:flex-row justify-between items-start gap-6">
        <div>
          <OrderHeading number={order.batch_number} status={order.status} />
          <p translate="no" className="text-slate-500 font-medium mt-2">{order.product_name}</p>
        </div>
        {!reordering && (
          <button onClick={() => setReordering(true)} className="inline-flex items-center gap-2 bg-rivix text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-lg shadow-rivix/30 hover:bg-rivix-dark transition-all">
            <RotateCw size={16} />{t('portal.order.reorder')}
          </button>
        )}
      </div>

      {reordering && (
        <OrderRequestForm
          kind="reorder"
          sourceOrderId={order.id}
          sourceBatch={order.batch_number}
          // Each product with its sizes. Imported orders have no size list, so their quantity starts as "One size".
          initialItems={(items.length ? items : [{ product_name: order.product_name, quantity: order.quantity }]).map((it) => ({
            product_name: it.product_name || '',
            sizes: Array.isArray(it.size_breakdown) && it.size_breakdown.length ? it.size_breakdown : [{ size: 'One size', qty: it.quantity || 1 }],
            branding: it.branding ?? null,
          }))}
          onCancel={() => setReordering(false)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          <div className="bg-white rounded-3xl p-5 sm:p-8 border border-slate-100 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
            <div className="space-y-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Calendar size={12} />
                {t('portal.order.orderDate')}
              </p>
              <p className="text-sm font-bold text-slate-900">{formatDate(order.order_date, undefined, locale)}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Package size={12} />
                {t('portal.common.quantity')}
              </p>
              <p className="text-sm font-bold text-slate-900">{t('portal.common.units', { count: Number(order.quantity) || 0 })}</p>
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <MapPin size={12} />
                {order.delivery_location ? t('portal.order.delivery') : t('portal.order.origin')}
              </p>
              <p translate="no" className="text-sm font-bold text-slate-900">{order.delivery_location || order.origin || '—'}</p>
            </div>
          </div>

          {items.length > 0 && (
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100"><h3 className="font-bold text-slate-900">{t('portal.order.products')}</h3></div>
              <div className="p-5 sm:p-8 space-y-4">
                {items.map((it: any) => (
                  <div key={it.id} className="rounded-2xl border border-slate-100 p-4 text-sm space-y-1">
                    <p className="font-bold text-slate-900"><span translate="no">{it.product_name}</span> <span className="text-slate-400 font-semibold">× {formatNumber(Number(it.quantity) || 0, locale)}</span></p>
                    <SizeBreakdown sizes={it.size_breakdown} fallbackText={it.sizing} />
                    <ItemSpec fabric={it.fabric} standard={it.safety_standard} />
                    {it.branding && <p className="text-slate-500">{t('portal.order.branding')} <span translate="no">{it.branding}</span></p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(order.carrier || order.tracking_number) && (
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100"><h3 className="font-bold text-slate-900">{t('portal.order.shipping')}</h3></div>
              <div className="p-5 sm:p-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{t('portal.order.carrier')}</p>
                  <p translate="no" className="text-sm font-semibold text-slate-700">{order.carrier || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{t('portal.order.trackingNumber')}</p>
                  <p translate="no" className="text-sm font-semibold text-slate-700 break-all">{order.tracking_number || '—'}</p>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100"><h3 className="font-bold text-slate-900">{t('portal.order.progress')}</h3></div>
            <div className="p-5 sm:p-8 space-y-4">
              {events.length === 0 && <p className="text-sm text-slate-400">{t('portal.order.noUpdates')}</p>}
              {events.map((e: any) => (
                <div key={e.id} className="text-sm border-l-2 border-slate-100 pl-4">
                  <p className="font-semibold text-slate-900">{e.status ? statusLabel(e.status) : t('portal.order.update')}</p>
                  {e.note && <p translate="no" className="text-slate-500">{e.note}</p>}
                  <p className="text-xs text-slate-400">{formatDateTime(e.created_at, undefined, locale)}</p>
                </div>
              ))}
            </div>
          </div>


          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">{t('portal.order.techSpecs')}</h3>
            </div>
            <div className="p-5 sm:p-8 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {[
                // From the products when they have it (newer orders); older orders keep the order-level fields.
                { label: t('portal.order.primaryFabric'), value: Array.from(new Set(items.map((it: any) => it.fabric).filter(Boolean))).join('; ') || order.material },
                { label: t('portal.order.safetyStandardTitle'), value: Array.from(new Set(items.map((it: any) => it.safety_standard).filter(Boolean))).join('; ') || order.safety_standard },
              ].filter(item => item.value).map(item => (
                <div key={item.label}>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{item.label}</p>
                  <p translate="no" className="text-sm font-semibold text-slate-700">{item.value}</p>
                </div>
              ))}
              {!order.material && !order.safety_standard && !items.some((it: any) => it.fabric || it.safety_standard) && (
                <p className="text-sm text-slate-400 col-span-2">{t('portal.order.noSpec')}</p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-8">
          <div className="bg-white rounded-3xl p-5 sm:p-8 border border-slate-100 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-6 flex items-center gap-2">
              <ShieldCheck className="text-emerald-500" size={20} />
              {t('portal.order.documents')}
            </h3>
            <DocumentList documents={docs} empty={t('portal.order.noDocuments')} />
            <RequestDocument orderId={order.id} status={order.status} />
          </div>
        </div>
      </div>

    </div>
  );
}
