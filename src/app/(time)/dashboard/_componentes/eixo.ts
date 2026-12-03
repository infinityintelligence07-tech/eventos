const PASSOS = [1, 2, 5];

/** Topo do eixo e as linhas de grade: até quatro passos "redondos" (1, 2 ou 5 × potência de 10) acima do maior mês. */
export function escalaDoEixo(maiorCentavos: number): { topo: number; marcas: number[] } {
  if (maiorCentavos <= 0) return { topo: 0, marcas: [0] };
  let potencia = 100; // R$ 1
  for (;;) {
    for (const passo of PASSOS) {
      const tamanho = passo * potencia;
      if (maiorCentavos / tamanho <= 4) {
        const quantas = Math.max(1, Math.ceil(maiorCentavos / tamanho));
        return { topo: quantas * tamanho, marcas: Array.from({ length: quantas + 1 }, (_, indice) => indice * tamanho) };
      }
    }
    potencia *= 10;
  }
}
