'use client';
import { use } from 'react';
import DealBuildView from '@/components/DealBuildView';

// A Deal Room build sent to this rep (2026-12-01). The route checks it is theirs (or their customer's).
export default function RepDealBuild({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <DealBuildView id={id} back="/rep/requests" />;
}
