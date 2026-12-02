'use client';
import { use } from 'react';
import DealBuildView from '@/components/DealBuildView';

// A sent Deal Room build, for an admin (2026-12-01).
export default function AdminDealBuild({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <DealBuildView id={id} back="/admin/requests" />;
}
