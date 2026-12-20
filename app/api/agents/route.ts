import { NextResponse } from 'next/server';
import { getStore } from '../../../lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({ agents: getStore().listAgents() });
}
