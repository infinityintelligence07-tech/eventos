import { CheckCheck, MessagesSquare, Paperclip, Phone, Search, SendHorizontal, Smartphone, Users } from "lucide-react";
import type { Metadata } from "next";

import { Aviso, CabecalhoDaPagina, CARTAO, Chip, TITULO_DE_SECAO } from "@/app/(time)/_componentes/ui";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Central de conversas" };

// Tudo aqui é desenho: nomes e mensagens inventados, nada é lido do banco nem enviado. A tela de verdade entra
// quando os números corporativos estiverem ligados pelo WAHA.

const CONVERSAS = [
  { nome: "Marina Prado", iniciais: "MP", trecho: "Confirmado, estarei lá às 7h!", hora: "09:42", naoLidas: 0, atual: true },
  { nome: "Rafael Antunes", iniciais: "RA", trecho: "Meu voo mudou de horário?", hora: "09:15", naoLidas: 2, atual: false },
  { nome: "Bianca Torres", iniciais: "BT", trecho: "Você: Segue a sua escala do evento…", hora: "Ontem", naoLidas: 0, atual: false },
  { nome: "Caio Menezes", iniciais: "CM", trecho: "Posso ir de carona com a Bianca?", hora: "Ontem", naoLidas: 1, atual: false },
  { nome: "Lívia Sampaio", iniciais: "LS", trecho: "Você: Seu quarto fica no Hotel Central.", hora: "Seg.", naoLidas: 0, atual: false },
];

const MENSAGENS = [
  { de: "time", texto: "Oi, Marina! Você foi escalada para servir na Imersão de 10 a 12/04, em Porto Alegre. Função: Staff.", hora: "09:30" },
  { de: "time", texto: "Chegada no dia 10 às 7h. Seu voo e o hotel seguem logo abaixo.", hora: "09:30" },
  { de: "staff", texto: "Oi! Que alegria, pode contar comigo.", hora: "09:41" },
  { de: "staff", texto: "Confirmado, estarei lá às 7h!", hora: "09:42" },
] as const;

const O_QUE_VEM = [
  { icone: Smartphone, titulo: "Número corporativo de cada um", texto: "Cada pessoa do time liga o próprio número corporativo ao sistema pelo WAHA, lendo um QR code." },
  { icone: MessagesSquare, titulo: "Conversa sem sair do sistema", texto: "As mensagens com o staff chegam e saem por aqui, com o histórico de cada pessoa num lugar só." },
  { icone: Users, titulo: "Junto com a escala", texto: "A copy do evento vai direto na conversa da pessoa e a resposta dela aparece ao lado da escala." },
];

export default async function PaginaCentralDeConversas() {
  await exigirAtor();
  return (
    <>
      <CabecalhoDaPagina
        titulo="Central de conversas"
        subtitulo="Conversar com o staff pelo próprio sistema, com os números corporativos do time."
        aoLadoDoTitulo={<Chip tom="neutro">em breve</Chip>}
      />
      <Aviso tom="informacao" titulo="Esta tela ainda não funciona: é uma prévia" className="mb-5">
        As conversas abaixo são um exemplo, com nomes inventados, para mostrar como vai ficar. Por enquanto as copys continuam saindo pela aba Comunicação, com o botão
        “Abrir WhatsApp”.
      </Aviso>

      <figure className={`${CARTAO} mb-6 overflow-hidden`}>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-separator)] px-5 py-3">
          <span className="text-[13px] font-medium text-[var(--ds-label-2)]">Prévia · conversas de exemplo</span>
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ds-label-2)]">
            <Phone size={14} aria-hidden />
            Número corporativo: ainda não conectado
          </span>
        </figcaption>
        {/* `inert`: o desenho não recebe foco nem clique; quem usa leitor de tela ouve só a legenda e o aviso acima. */}
        <div inert aria-hidden className="grid select-none grid-cols-1 opacity-90 md:grid-cols-[300px_1fr]">
          <div className="border-b border-[var(--ds-separator)] md:border-r md:border-b-0">
            <div className="p-3">
              <div className="flex h-10 items-center gap-2 rounded-[10px] bg-[var(--ds-fill-4)] px-3 text-[14px] text-[var(--ds-label-2)]">
                <Search size={16} />
                Buscar pessoa do staff
              </div>
            </div>
            <ul>
              {CONVERSAS.map((conversa) => (
                <li key={conversa.nome} className={`flex items-center gap-3 px-4 py-3 ${conversa.atual ? "bg-[var(--ds-tint-soft)]" : ""}`}>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--ds-fill-4)] text-[13px] font-semibold text-[var(--ds-label-2)]">{conversa.iniciais}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[14px] font-semibold">{conversa.nome}</span>
                      <span className="shrink-0 text-[12px] text-[var(--ds-label-2)]">{conversa.hora}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] text-[var(--ds-label-2)]">{conversa.trecho}</span>
                      {conversa.naoLidas > 0 && (
                        <span className="shrink-0 rounded-full bg-[var(--ds-brand)] px-1.5 text-[11px] font-semibold leading-[1.6] text-white tabular-nums">{conversa.naoLidas}</span>
                      )}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex min-h-[420px] flex-col">
            <div className="flex items-center gap-3 border-b border-[var(--ds-separator)] px-5 py-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--ds-fill-4)] text-[13px] font-semibold text-[var(--ds-label-2)]">MP</span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">Marina Prado</span>
                <span className="block text-[12px] text-[var(--ds-label-2)]">Staff · Imersão de 10 a 12/04</span>
              </span>
            </div>
            <ul className="flex flex-1 flex-col gap-2 bg-[var(--ds-fill-4)] px-5 py-4">
              {MENSAGENS.map((mensagem) => {
                const doTime = mensagem.de === "time";
                return (
                  <li
                    key={mensagem.texto}
                    className={`max-w-[78%] rounded-[14px] px-3 py-2 text-[14px] shadow-[var(--ds-shadow-1)] ${
                      doTime ? "self-end bg-[var(--ds-tint-soft)] text-[var(--ds-label)]" : "self-start bg-[var(--ds-surface)] text-[var(--ds-label)]"
                    }`}
                  >
                    {mensagem.texto}
                    <span className="mt-1 flex items-center justify-end gap-1 text-[11px] text-[var(--ds-label-2)]">
                      {mensagem.hora}
                      {doTime && <CheckCheck size={14} />}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center gap-2 border-t border-[var(--ds-separator)] px-4 py-3">
              <Paperclip size={18} className="shrink-0 text-[var(--ds-label-2)]" />
              <div className="flex h-10 flex-1 items-center rounded-[10px] bg-[var(--ds-fill-4)] px-3 text-[14px] text-[var(--ds-label-2)]">Escreva uma mensagem</div>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-fill-4)] text-[var(--ds-label-2)]">
                <SendHorizontal size={18} />
              </span>
            </div>
          </div>
        </div>
      </figure>

      <h2 className={`${TITULO_DE_SECAO} mb-3`}>O que vai dar para fazer</h2>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {O_QUE_VEM.map(({ icone: Icone, titulo, texto }) => (
          <li key={titulo} className={`${CARTAO} px-5 py-4`}>
            <Icone size={22} aria-hidden className="mb-2 text-[var(--ds-tint-text)]" />
            <p className="text-[15px] font-semibold">{titulo}</p>
            <p className="mt-1 text-[14px] text-[var(--ds-label-2)]">{texto}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
