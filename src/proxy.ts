import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isAdminUser, isRepUser, isSupplierUser, homePathFor } from '@/lib/admin-auth';
import { readAdminSession, adminNextStep } from '@/lib/admin-session';
import { supabasePublicKey } from '@/lib/supabase-keys';

// The staff area (2026-12-02): /admin and /rep requests carry this header to the page, so the root layout ships only the
// minimal shared wording there (never the customer side's). A forged header could only change which public wording a
// page ships (wording is never secret); each area's own layout still sends its own groups.
const AREA_HEADER = 'x-rivix-area';
// Every page goes through here (2026-12-02): a copy of the header sent by the browser is always removed, and only the
// staff areas get it set, by the proxy itself.
const staffNext = (request: NextRequest) => { const headers = new Headers(request.headers); headers.set(AREA_HEADER, 'staff'); return NextResponse.next({ request: { headers } }); };
const cleanNext = (request: NextRequest) => { const headers = new Headers(request.headers); headers.delete(AREA_HEADER); return NextResponse.next({ request: { headers } }); };

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Gate all /admin routes — require a real login that has the admin role.
  // Every admin has their own email + password; all admins have equal access.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    let response = staffNext(request);

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      supabasePublicKey(),
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = staffNext(request);
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    const s = await readAdminSession(supabase);

    if (!s.isAdmin) {
      const loginUrl = new URL('/admin-login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Two-step sign-in (task 8): an admin needs an authenticator app and must enter its code (aal2) before any admin
    // screen. No authenticator yet -> set it up; set up but password-only session -> enter the code.
    const step = adminNextStep(s);
    if (step) {
      const mfaUrl = new URL('/admin-mfa', request.url);
      mfaUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(mfaUrl);
    }

    return response;
  }

  // Rep area — only sales reps (and admins) may enter.
  if (pathname === '/rep' || pathname.startsWith('/rep/')) {
    let response = staffNext(request);

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      supabasePublicKey(),
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = staffNext(request);
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    const { data: { user } } = await supabase.auth.getUser();

    if (!isRepUser(user) && !isAdminUser(user)) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }

    return response;
  }

  // Uniform Replication is Sales Rep/Admin-only per the 2026-09-25 decision —
  // customers get zero access, not even a read-only view. The nav link is
  // already hidden, but that alone doesn't stop someone hitting the URL
  // directly, so block it here regardless of login state.
  if (pathname.startsWith('/portal/replication')) {
    return NextResponse.redirect(new URL('/portal', request.url));
  }

  // Gate all /portal routes — require a real, logged-in Supabase session
  if (pathname.startsWith('/portal')) {
    let response = cleanNext(request);

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      supabasePublicKey(),
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = cleanNext(request);
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    // getUser() (not getSession()) actually revalidates the token with Supabase,
    // rather than trusting whatever's in the cookie.
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }

    // The portal is for customers only. A rep, admin or supplier who opens a /portal address goes to their own area
    // (/rep, /admin or /supplier, where the two-step checks apply) instead of seeing an empty customer portal.
    if (isRepUser(user) || isAdminUser(user) || isSupplierUser(user)) {
      return NextResponse.redirect(new URL(homePathFor(user), request.url));
    }

    return response;
  }

  // Supplier Hub (2026-11-27): suppliers only, and only after their two-step sign-in (aal2). Anyone else goes to their own
  // area; a signed-out visitor goes to the supplier sign-in. Approval, suspension and the NDA are checked by the pages and
  // by every supplier API (supplier-session.ts).
  if (pathname === '/supplier' || pathname.startsWith('/supplier/')) {
    let response = cleanNext(request);
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      supabasePublicKey(),
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = cleanNext(request);
            cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          },
        },
      }
    );
    const s = await readAdminSession(supabase); // the validated user and their assurance level (works for any role)
    if (!s.user) return NextResponse.redirect(new URL('/supplier-login', request.url));
    if (!isSupplierUser(s.user)) return NextResponse.redirect(new URL(homePathFor(s.user), request.url));
    if (s.aal !== 'aal2') return NextResponse.redirect(new URL('/supplier-mfa', request.url));
    return response;
  }

  return cleanNext(request);
}

// Every page (2026-12-02, so a browser-sent area header is removed everywhere); not the API routes, Next's own files or
// static files (a dot in the last segment).
export const config = {
  matcher: ['/((?!api/|_next/|.*\\.[a-zA-Z0-9]+$).*)'],
};
