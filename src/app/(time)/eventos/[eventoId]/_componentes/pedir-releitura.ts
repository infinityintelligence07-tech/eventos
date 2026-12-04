/** Pede ao App Router para buscar a página de novo, dentro da transição (o clique já mostra "Carregando…"). */
export function pedirReleitura(router: { refresh: () => void }, iniciar: (trabalho: () => void) => void): void {
  iniciar(() => {
    router.refresh();
  });
}
