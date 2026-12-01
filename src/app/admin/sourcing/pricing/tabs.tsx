import Link from 'next/link';

// The Pricing pages' own tabs (2026-12-01, admin only).
export function PricingTabs() {
  const tabs = [['', 'Requests'], ['items', 'Master items'], ['market', 'Competitor prices'], ['assumptions', 'Assumptions']] as const;
  return (
    <nav className="flex flex-wrap gap-2 text-xs">
      {tabs.map(([href, name]) => <Link key={href} href={`/admin/sourcing/pricing${href ? `/${href}` : ''}`} className="px-2.5 py-1 rounded-md font-bold text-slate-500 bg-slate-100 hover:bg-slate-200">{name}</Link>)}
    </nav>
  );
}
