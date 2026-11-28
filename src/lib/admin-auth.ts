import type { User } from '@supabase/supabase-js';

// Roles live in app_metadata, which only the service role can write —
// a logged-in user cannot grant themselves a role, unlike user_metadata.
export function isAdminUser(user: User | null | undefined): boolean {
  return user?.app_metadata?.role === 'admin';
}

export function isRepUser(user: User | null | undefined): boolean {
  return user?.app_metadata?.role === 'rep';
}

/** A supplier login (Supplier Hub, 2026-11-27): only ever created from a RIVIX invite. */
export function isSupplierUser(user: User | null | undefined): boolean {
  return user?.app_metadata?.role === 'supplier';
}

// Where each kind of account lands after signing in.
export function homePathFor(user: User | null | undefined): string {
  if (isAdminUser(user)) return '/admin';
  if (isRepUser(user)) return '/rep';
  if (isSupplierUser(user)) return '/supplier';
  return '/portal';
}
