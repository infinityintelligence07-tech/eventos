/** Barra de vagas preenchidas. `total` 0 = vagas ainda não definidas (tracejada). A cor vem de quem usa. */
export function BarraDeVagas({ preenchidas, total, cor, className = "" }: { preenchidas: number; total: number; cor: string; className?: string }) {
  if (total <= 0) return <div aria-hidden className={`h-1.5 rounded-full border border-dashed border-[var(--ds-separator-strong)] ${className}`} />;
  const completa = preenchidas >= total;
  const largura = `${Math.min(100, Math.round((preenchidas / total) * 100))}%`;
  return (
    <div aria-hidden className={`h-1.5 overflow-hidden rounded-full bg-[var(--ds-surface-3)] ${className}`}>
      <div className={`h-full rounded-full ${completa ? "bg-[var(--ds-green)]" : cor}`} style={{ width: largura }} />
    </div>
  );
}

export function textoDasVagas(preenchidas: number, total: number): string {
  return total <= 0 ? "Vagas a definir" : `${preenchidas} de ${total} vagas`;
}
