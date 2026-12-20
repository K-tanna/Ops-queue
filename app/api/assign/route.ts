import { NextResponse } from 'next/server';
import { getStore } from '../../../lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Safe to call repeatedly: only unassigned requests are touched. */
export async function POST() {
  return NextResponse.json(getStore().runAssignment());
}
