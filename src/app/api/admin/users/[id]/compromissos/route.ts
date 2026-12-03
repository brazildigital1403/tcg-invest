import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { compromissosEmAberto } from '@/lib/adminCompromissos'

// GET /api/admin/users/[id]/compromissos
// So leitura: o que esta em aberto com a conta, para a ficha mostrar antes de suspender.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
    return NextResponse.json({ itens: await compromissosEmAberto(sb, id) })
  } catch (err: any) {
    console.error('[admin/users/[id]/compromissos GET]', err?.message)
    return NextResponse.json({ error: 'Não deu para conferir o que está em aberto' }, { status: 500 })
  }
}
