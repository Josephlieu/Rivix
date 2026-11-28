import Image from 'next/image';
import Link from 'next/link';
import SupplierI18n from '@/components/supplier/SupplierI18n';
import { SupplierGate, SupplierHeader } from '@/components/supplier/SupplierShell';

// The Supplier Hub area (2026-11-27). The proxy lets only suppliers past their two-step sign-in in; every supplier API checks
// approval, suspension and the NDA again (the gate below only explains them).
export default function SupplierLayout({ children }: { children: React.ReactNode }) {
  return (
    <SupplierI18n>
      <div className="min-h-screen bg-slate-50">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 sm:px-8">
          <Link href="/supplier" className="flex items-center gap-3"><Image src="/logo.png" alt="RIVIX" width={96} height={32} className="h-auto w-auto" /></Link>
          <SupplierHeader />
        </header>
        <main className="max-w-5xl mx-auto p-4 sm:p-8"><SupplierGate>{children}</SupplierGate></main>
      </div>
    </SupplierI18n>
  );
}
