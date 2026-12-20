import { NextResponse } from 'next/server';
import { getStore, type RequestFilter } from '../../../lib/db';
import { validateNewRequest } from '../../../lib/validate';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const filter: RequestFilter = {};

  const priority = params.get('priority');
  if (priority !== null && priority !== '' && priority !== 'all') {
    if (priority !== '1' && priority !== '2' && priority !== '3') {
      return NextResponse.json(
        { error: 'invalid_query', message: 'priority must be 1, 2, 3 or all.' },
        { status: 400 },
      );
    }
    filter.priority = Number(priority) as 1 | 2 | 3;
  }

  const assignment = params.get('assignment');
  if (assignment !== null && assignment !== '' && assignment !== 'all') {
    if (assignment !== 'assigned' && assignment !== 'unassigned') {
      return NextResponse.json(
        { error: 'invalid_query', message: 'assignment must be assigned, unassigned or all.' },
        { status: 400 },
      );
    }
    filter.assignment = assignment;
  }

  return NextResponse.json({ requests: getStore().listRequests(filter) });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'invalid_json', message: 'Request body must be valid JSON.' },
      { status: 400 },
    );
  }

  const result = validateNewRequest(body);
  if (!result.ok) {
    return NextResponse.json({ error: 'validation_failed', details: result.errors }, { status: 400 });
  }

  return NextResponse.json(getStore().createRequest(result.value), { status: 201 });
}
