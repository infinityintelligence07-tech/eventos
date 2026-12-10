"use client";

import { CircleAlert } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useOptimistic, useState, useTransition } from "react";

import type { PeriodoDaLista } from "@/modules/escala";

import { useRoteador } from "../../_componentes/ui/atividade";
import { CAMPO } from "../../_componentes/ui/classes";
import { Seletor } from "../../_componentes/ui/seletor";

// Período da lista de Escalas: os próximos 30, 60 ou 90 dias, ou as datas "De" e "Até". Tudo fica na URL.
// Com data preenchida, ela vale no lugar do período; escolher um período de novo limpa as datas.
// A regra (o que vale, "Até" antes de "De") é do servidor: aqui os campos só levam as datas para a URL.

const ESPERA_MS = 400;

type Props = {
  periodo: PeriodoDaLista;
  /** O que a lista está usando agora. */
  valendo: "datas" | "periodo";
  /** As datas da URL já conferidas pelo servidor (AAAA-MM-DD). */
  de: string | null;
  ate: string | null;
  /** Mensagem do servidor quando as datas da URL não puderam valer ("Até" antes de "De"). */
  erro: string | null;
  periodos: readonly PeriodoDaLista[];
  periodoPadrao: PeriodoDaLista;
  /** Primeiro e último dia que o calendário dos campos aceita. */
  limites: { min: string; max: string };
};

export function FiltroDePeriodo({ periodo, valendo, de, ate, erro, periodos, periodoPadrao, limites }: Props) {
  const router = useRoteador();
  const caminho = usePathname();
  const parametros = useSearchParams();
  const baseId = useId();
  const periodoId = `${baseId}-periodo`;
  const erroId = `${baseId}-erro`;
  const [campos, setCampos] = useState({ de: de ?? "", ate: ate ?? "" });
  // Data pela metade (o ano "0002" de quem ainda está digitando "2027") fica fora dos limites: não vai para a URL.
  const [completos, setCompletos] = useState({ de: true, ate: true });
  const comDatas = valendo === "datas";
  const naUrl = comDatas ? "" : periodo === periodoPadrao ? "" : String(periodo);
  const [escolhido, setEscolhido] = useOptimistic(naUrl);
  const [, navegar] = useTransition();

  const endereco = useCallback(
    (mudancas: Record<string, string | null>) => {
      const proximos = new URLSearchParams(parametros);
      for (const [nome, valor] of Object.entries(mudancas)) {
        if (valor) proximos.set(nome, valor);
        else proximos.delete(nome);
      }
      const texto = proximos.toString();
      return texto ? `${caminho}?${texto}` : caminho;
    },
    [caminho, parametros],
  );

  // "Limpar filtros", o voltar do navegador ou um link colado: os campos acompanham a URL.
  useEffect(() => {
    setCampos({ de: de ?? "", ate: ate ?? "" });
    setCompletos({ de: true, ate: true });
  }, [de, ate]);

  const mudou = campos.de !== (de ?? "") || campos.ate !== (ate ?? "");
  const podeIr = mudou && completos.de && completos.ate;

  // Aplica sozinho, um instante depois de parar de mexer (quem digita o dia "15" passa pelo "01").
  useEffect(() => {
    if (!podeIr) return;
    const espera = setTimeout(() => router.push(endereco({ de: campos.de || null, ate: campos.ate || null })), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [podeIr, campos, router, endereco]);

  // A mensagem é sobre as datas da URL: some assim que alguém mexe nos campos.
  const mensagem = mudou ? null : erro;

  // Com datas valendo, a lista de períodos mostra isso e oferece os três períodos; escolher um limpa as datas.
  const opcoes = periodos.filter((dias) => comDatas || dias !== periodoPadrao).map((dias) => ({ valor: String(dias), rotulo: `Próximos ${dias} dias` }));

  return (
    <>
      <div className="flex items-center gap-2 text-[13px] text-[var(--ds-label-2)]">
        <label htmlFor={periodoId}>Período</label>
        <Seletor
          id={periodoId}
          rotulo="Período"
          className="w-auto min-w-[140px] max-w-[min(360px,100%)]"
          vazio={comDatas ? "Pelas datas ao lado" : `Próximos ${periodoPadrao} dias`}
          opcoes={opcoes}
          valor={escolhido}
          aoMudar={(novo) =>
            navegar(() => {
              setEscolhido(novo);
              // Com datas valendo, o vazio é "Pelas datas": escolhê-lo de novo não muda nada.
              if (comDatas && !novo) return;
              router.push(endereco({ periodo: novo === String(periodoPadrao) ? null : novo || null, de: null, ate: null }));
            })
          }
        />
      </div>
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Datas dos eventos (horário de Brasília)</legend>
        {(["de", "ate"] as const).map((campo) => (
          <CampoDeData
            key={campo}
            rotulo={campo === "de" ? "De" : "Até"}
            valor={campos[campo]}
            min={limites.min}
            max={limites.max}
            invalido={Boolean(mensagem)}
            descritoPor={mensagem ? erroId : undefined}
            aoMudar={(valor, completo) => {
              setCampos((atuais) => ({ ...atuais, [campo]: valor }));
              setCompletos((atuais) => ({ ...atuais, [campo]: completo }));
            }}
          />
        ))}
      </fieldset>
      {mensagem && (
        <p id={erroId} role="alert" className="flex basis-full items-center gap-1 text-[13px] font-medium text-[var(--ds-red-deep)]">
          <CircleAlert size={14} aria-hidden className="shrink-0" />
          {mensagem}
        </p>
      )}
    </>
  );
}

function CampoDeData({
  rotulo,
  valor,
  min,
  max,
  invalido,
  descritoPor,
  aoMudar,
}: {
  rotulo: string;
  valor: string;
  min: string;
  max: string;
  invalido: boolean;
  descritoPor?: string;
  /** `completo`: vazio ou uma data dentro dos limites do calendário. */
  aoMudar: (valor: string, completo: boolean) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-[13px] text-[var(--ds-label-2)]">
      {rotulo}
      <input
        id={id}
        type="date"
        value={valor}
        min={min}
        max={max}
        onChange={(evento) => aoMudar(evento.target.value, evento.target.validity.valid)}
        aria-invalid={invalido ? true : undefined}
        aria-describedby={descritoPor}
        className={`${CAMPO} w-[9.5rem] ${invalido ? "border-[var(--ds-red-deep)]" : ""}`}
      />
    </label>
  );
}
