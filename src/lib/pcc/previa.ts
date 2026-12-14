import type { Metadata } from 'next'

// Previa de link das paginas do Poke Creators Club. Pagina sem openGraph proprio herda o titulo da
// Bynx do layout raiz; pagina com openGraph perde a imagem herdada. Por isso os dois saem juntos
// daqui. "arte" e a pasta, dentro de /pokecreatorsclub, que tem o opengraph-image ('' = a casa).
export function previaPcc(titulo: string, descricao: string, caminho: string, arte: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  const imagem = { url: ['/pokecreatorsclub', arte, 'opengraph-image'].filter(Boolean).join('/'), width: 1200, height: 630, alt: titulo }
  return {
    openGraph: { title: titulo, description: descricao, url: `https://bynx.gg/pokecreatorsclub${caminho}`, siteName: 'Bynx', locale: 'pt_BR', type: 'website', images: [imagem] },
    twitter: { card: 'summary_large_image', title: titulo, description: descricao, images: [imagem.url] },
  }
}
