import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/admin-auth'
import { bloqueiosDeExclusao } from '@/lib/adminExclusao'

// GET /api/admin/users/[id]/exclusao
// So leitura: diz o que impede a exclusao, para a ficha mostrar antes de pedir qualquer confirmacao.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const unauth = await requireAdmin(req)
    if (unauth) return unauth

    const { id } = await ctx.params
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!)
    return NextResponse.json({ bloqueios: await bloqueiosDeExclusao(sb, id) })
  } catch (err: any) {
    console.error('[admin/users/[id]/exclusao GET]', err?.message)
    return NextResponse.json({ error: 'Não deu para conferir os vínculos da conta' }, { status: 500 })
  }
}
