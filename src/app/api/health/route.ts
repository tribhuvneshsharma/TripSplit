import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  try {
    const supabase = createServerSupabaseClient();
    const { error } = await supabase.from('trips').select('id').limit(1);
    if (error) {
      return NextResponse.json({ ok: false, db: 'error', error: error.message }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      db: 'connected',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Health check failed' },
      { status: 500 }
    );
  }
}
