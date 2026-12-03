/**
 * src/lib/lerTudo.ts
 *
 * ★ O PostgREST do Supabase devolve NO MAXIMO 1000 linhas por resposta, e sem erro nenhum. Quem precisa de
 * tudo le em paginas. Foi isso que zerou a coluna "Cartas" do admin (03/12/2026): a lista buscava as cartas
 * de todos os usuarios numa consulta so, com mais de 11 mil linhas, e os cadastros novos apareciam com 0.
 *
 * A consulta recebida precisa vir com ORDEM ESTAVEL (ex.: .order('id')), senao as paginas se sobrepoem.
 * Erro em qualquer pagina vira throw: um total parcial vira numero errado na tela.
 */

type Resposta = { data: unknown; error: { message: string } | null }
type Pagina = (de: number, ate: number) => PromiseLike<Resposta>

export async function lerTudo<T>(pagina: Pagina, tamanho = 1000, tetoPaginas = 200): Promise<T[]> {
  const tudo: T[] = []
  for (let i = 0; i < tetoPaginas; i++) {
    const { data, error } = await pagina(i * tamanho, (i + 1) * tamanho - 1)
    if (error) throw new Error(error.message)
    const linhas = (data as T[] | null) || []
    tudo.push(...linhas)
    if (linhas.length < tamanho) return tudo
  }
  throw new Error(`lerTudo: passou de ${tetoPaginas} paginas de ${tamanho} linhas`)
}

export function emLotes<T>(itens: T[], tamanho = 200): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho))
  return lotes
}

/**
 * `.in()` com muitos ids estoura a URL e ainda cai no corte de 1000: quebra os ids em lotes e le cada lote
 * inteiro, ate 4 lotes em paralelo.
 */
export async function lerTudoPorIds<T>(ids: string[], pagina: (lote: string[], de: number, ate: number) => PromiseLike<Resposta>, porLote = 200): Promise<T[]> {
  const tudo: T[] = []
  for (const grupo of emLotes(emLotes(ids, porLote), 4)) {
    const partes = await Promise.all(grupo.map(lote => lerTudo<T>((de, ate) => pagina(lote, de, ate))))
    for (const p of partes) tudo.push(...p)
  }
  return tudo
}
