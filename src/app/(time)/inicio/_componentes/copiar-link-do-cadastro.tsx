"use client";

import { Copy, Link as IconeDeLink } from "lucide-react";

import { useToast } from "../../_componentes/ui/toast";

/** Atalho que copia o endereço do "Meu cadastro" para mandar ao staff. Não grava nada. */
export function CopiarLinkDoCadastro({ link, classeDoAzulejo, classeDoRotulo }: { link: string; classeDoAzulejo: string; classeDoRotulo: string }) {
  const toast = useToast();

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      toast.sucesso("Link do cadastro copiado. Cole na conversa com o staff.");
    } catch {
      toast.erro(`Não foi possível copiar automaticamente. O link é ${link}`);
    }
  }

  return (
    <>
      <span aria-hidden className={classeDoAzulejo}>
        <IconeDeLink size={18} />
      </span>
      <button type="button" onClick={copiar} className={classeDoRotulo}>
        Copiar link do cadastro do staff
      </button>
      <Copy size={16} aria-hidden className="shrink-0 text-[var(--ds-label-3)]" />
    </>
  );
}
