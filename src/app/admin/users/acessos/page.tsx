import { redirect } from 'next/navigation'

// A tela de acessos virou uma visao da lista de usuarios (03/12/2026): quem sumiu ha 30 dias, do mais recente
// para o mais antigo, que e quem ainda da para trazer de volta.
export default function AcessosPage() {
  redirect('/admin/users?v=sumidos30')
}
