import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { readAdminSession } from '@/lib/admin-session';
import { isSupplierUser } from '@/lib/admin-auth';
import { currentNdaVersion, deny } from '@/lib/supplier-hub/server';

// Where this supplier login stands (2026-11-27): approval status, the supplier's name (their own company) and whether the
// current NDA is accepted. Answers even while pending or suspended, so the pages can say why access is limited.
export async function GET() {
  const s = await readAdminSession(await createSupabaseServerClient());
  if (!s.user) return deny(401, 'signed_out', 'Please sign in.');
  if (!isSupplierUser(s.user)) return deny(403, 'not_supplier', 'Only supplier accounts can use this.');
  if (s.aal !== 'aal2') return deny(401, 'two_step_required', 'Finish the two-step sign-in first.');
  const admin = createAdminClient();
  const { data } = await admin.from('supplier_users').select('status, supplier:suppliers(name, active)').eq('user_id', s.user.id).maybeSingle();
  const su = data as unknown as { status: string; supplier: { name: string; active: boolean } | null } | null;
  const version = await currentNdaVersion(admin);
  const { data: acc } = version === null ? { data: [] } : await admin.from('nda_acceptances').select('id').eq('user_id', s.user.id).eq('version', version).limit(1);
  return NextResponse.json({
    email: s.user.email, status: su ? (su.supplier?.active ? su.status : 'supplier_inactive') : 'no_supplier_link', supplier: su?.supplier?.name ?? null,
    nda: { version, accepted: Boolean(acc?.length) },
  });
}
