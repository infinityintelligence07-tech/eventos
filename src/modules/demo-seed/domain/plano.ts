import { createHash } from "node:crypto";

import { idDemo } from "./ids";

// Plano do seed de demonstração completo (ADR 0019, revisão de 10/12/2026): o painel preenchido como se o time inteiro
// usasse o sistema no dia a dia. Para cada evento do calendário, o plano monta a escala, coloca gente nas vagas e segue o
// fluxo até onde ele teria chegado na "data de hoje" da demonstração: trilhas enviadas e aprovadas, copies marcadas como
// enviadas, voos pedidos e emitidos, hotel com quartos, caronas e respostas de disponibilidade.
// Função pura: tudo vem da entrada, nada lê relógio nem banco. A mesma entrada gera as mesmas linhas e os mesmos ids.

export type TipoDaTrilhaDaDemo = "COM_VOO" | "SEM_VOO";
export type StatusDaTrilhaDaDemo = "EM_MONTAGEM" | "AGUARDANDO_APROVACAO" | "DEVOLVIDA" | "APROVADA";
type StatusEscalaDaDemo = "SEM_ESCALA" | "RASCUNHO" | "AGUARDANDO_APROVACAO" | "DEVOLVIDA" | "APROVADA" | "COMUNICADA";

/** Dias antes do começo do evento (os mesmos de eventos.configuracao; o script lê e passa). */
export type PrazosDaDemo = Record<TipoDaTrilhaDaDemo, { liberacao: number; envio: number; aprovacao: number }>;

export type EventoDaDemo = {
  id: string;
  tipoEventoId?: string | null;
  tipoSigla: string | null;
  tipoNome: string | null;
  codigo: string | null;
  inicio: Date;
  fim: Date;
  statusEscala: string;
  aprovadoEm: string | null;
  aprovadoPor: string | null;
  semVoo: boolean;
  semHospedagem: boolean;
  local: { nome: string; cidade: string; uf: string } | null;
  /** Códigos de função que o tipo do evento aceita. Vazio = sem restrição. */
  funcoesHabilitadas: readonly string[];
};

export type EscalaExistente = {
  id: string;
  eventoId: string;
  funcaoId: string | null;
  vagas: number;
  horaInicio: string;
  confirmadaEm: string | null;
  confirmadaPor: string | null;
};

export type FuncaoDaDemo = { id: string; codigo: string; nome: string };

export type PessoaDaDemo = {
  id: string;
  uf: string | null;
  cidade: string | null;
  sexo: "F" | "M" | null;
  /** Ids das funções em que a pessoa está habilitada. */
  funcoes: readonly string[];
  /** Lugares do carro da pessoa. Nulo = sem carro cadastrado. */
  lugares: number | null;
};

/** O que a copy de escalação precisa de cada pessoa. O nome fica de fora: o seed não lê core.pessoa. */
export type ContextoDaCopyDaDemo = {
  evento: { codigo: string | null; tipoNome: string | null; dataInicio: string; dataFim: string; local: { nome: string; cidade: string } | null };
  pessoa: { sexo: "F" | "M" | null; funcao: string | null; deslocamento: Deslocamento | null; horaInicio: string | null };
};

export type CopyDaDemo = { texto: string; dadosHash: string; pronta: boolean };

/** Viagem de carro próprio que entra na solicitação de custo. */
export type ViagemDaDemo = { km: number; idaVolta: boolean; consumoKmL: number; pedagioCentavos: number };

/** Solicitação de custo calculada com as regras do sistema (o script injeta o cálculo). */
export type CustoDaDemo = {
  itens: { categoria: string; regraCustoId: string | null; descricao: string; quantidade: number; valorCentavos: number }[];
  viagem: { precoLitroCentavos: number; combustivelCentavos: number; pedagioCentavos: number; depreciacaoCentavos: number; totalCentavos: number; nivel: string } | null;
  totalCentavos: number;
  nivel: "NENHUM" | "ALERTA" | "CRITICO";
};

export type PedidoDeCusto = { tipoEventoId: string | null; uf: string | null; data: string; dias: number; horas: number; viagem: ViagemDaDemo | null };

export type EntradaDoPlano = {
  /** Eventos não cancelados e sem dado operacional que não seja do seed. O plano escolhe os que caem na janela. */
  eventos: readonly EventoDaDemo[];
  /** Linhas de escala vivas desses eventos (as que a regra de vagas já criou). */
  escalas: readonly EscalaExistente[];
  funcoes: readonly FuncaoDaDemo[];
  pessoas: readonly PessoaDaDemo[];
  /** Dias (AAAA-MM-DD) em que a pessoa já está ocupada por convocação que não é do seed. */
  ocupacoes: readonly { pessoaId: string; de: string; ate: string }[];
  /** A "data de hoje" da demonstração. */
  hoje: Date;
  /** Eventos que começam antes deste dia ficam de fora. */
  desde: Date;
  prazos: PrazosDaDemo;
  modeloDeEscalacaoId: string | null;
  /** Gera a copy com o motor do sistema, para o hash bater com o que a tela calcula. Nulo = sem copies. */
  copiar: ((contexto: ContextoDaCopyDaDemo, instante: Date) => CopyDaDemo) | null;
  /** Calcula a solicitação de custo com as regras do sistema. Ausente ou nulo = sem custos. */
  custear?: ((pedido: PedidoDeCusto) => CustoDaDemo) | null;
};

type Deslocamento = "CARRO_PROPRIO" | "CARONA" | "CARRO_IAM" | "UBER" | "ONIBUS" | "VOO";

export type Linha = Record<string, string | number | boolean | null>;

/** Alteração em linha que já existia: o manifesto guarda o antes e o depois. */
export type Alteracao = { id: string; antes: Linha; depois: Linha };

export type PlanoDoSeed = {
  locais: Linha[];
  escalas: Linha[];
  caronas: Linha[];
  convocacoes: Linha[];
  trilhas: Linha[];
  mensagens: Linha[];
  pedidos: Linha[];
  trechos: Linha[];
  voosPrevistos: Linha[];
  hospedagens: Linha[];
  quartos: Linha[];
  ocupantes: Linha[];
  enquetes: Linha[];
  enquetesEvento: Linha[];
  disponibilidades: Linha[];
  solicitacoes: Linha[];
  itensDeCusto: Linha[];
  deslocamentos: Linha[];
  eventosAlterados: Alteracao[];
  escalasConfirmadas: Alteracao[];
};

/** O histórico real da base começa em setembro de 2026. Nenhum carimbo do seed fica antes disso. */
export const PISO_DO_HISTORICO = new Date("2026-09-01T03:00:00.000Z");

/** Masterclass não tem trilha: a escala entra em montagem a esta distância do evento. */
const DIAS_DA_MASTERCLASS = 40;
/** A esta distância a escala da Masterclass já foi concluída por quem monta. */
const DIAS_DA_MASTERCLASS_CONCLUIDA = 7;
/** Quantas pessoas além da equipe respondem a enquete de disponibilidade de cada evento. */
const RESPOSTAS_EXTRAS = 5;
/** A enquete de um mês abre esta quantidade de dias antes do dia 1º e fica aberta por DIAS_DA_ENQUETE. */
const ANTECEDENCIA_DA_ENQUETE = 45;
const DIAS_DA_ENQUETE = 10;

/** Equipe de um evento que ainda não tem nenhuma linha de escala. Código da função → vagas. */
const EQUIPE_PADRAO: Record<string, readonly (readonly [string, number])[]> = {
  MC: [
    ["LIDER_MC", 1],
    ["STAFF", 2],
  ],
  ASM: [
    ["LIDER_EVENTO", 1],
    ["STAFF_LIDER", 3],
    ["STAFF", 6],
    ["DJ", 1],
    ["SOCIAL_MEDIA", 1],
    ["FOTOGRAFO", 1],
    ["CAMARIM", 1],
  ],
  CONF: [
    ["LIDER", 4],
    ["DJ", 1],
    ["SOCIAL_MEDIA", 1],
    ["FOTOGRAFO", 1],
    ["CAMARIM", 1],
  ],
  OUTROS: [
    ["LIDER_EVENTO", 1],
    ["STAFF_LIDER", 1],
    ["STAFF", 4],
    ["DJ", 1],
    ["FOTOGRAFO", 1],
  ],
};

/** Aeroporto usado na demonstração para cada UF que aparece no calendário. Sem a UF, o trecho fica só com a cidade. */
const AEROPORTO_DA_UF: Record<string, string> = { SP: "GRU", SC: "FLN", RS: "POA", GO: "GYN", ES: "VIX", PR: "CWB", DF: "BSB", RJ: "GIG", MG: "CNF", BA: "SSA" };
const COMPANHIAS = [
  ["LATAM", "LA"],
  ["GOL", "G3"],
  ["AZUL", "AD"],
] as const;
const PREFERENCIAS = ["MANHA", "TARDE", "NOITE", "QUALQUER"] as const;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function md5(texto: string): string {
  return createHash("md5").update(texto).digest("hex");
}

/** Número estável de 0 a 2^32-1 para a chave. Decide as variações da demonstração sem sorteio. */
function numero(chave: string): number {
  return Number.parseInt(md5(chave).slice(0, 8), 16);
}

function sha256(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

export function diaEmSaoPaulo(instante: Date): string {
  return instante.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export function somarDias(dia: string, dias: number): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(ano!, (mes ?? 1) - 1, (d ?? 1) + dias)).toISOString().slice(0, 10);
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}

/** Instante do dia e da hora em São Paulo (UTC-3, sem horário de verão). */
function instanteEm(dia: string, hora: string): Date {
  return new Date(`${dia}T${hora}:00-03:00`);
}

function cidadeComUf(cidade: string, uf: string): string {
  return `${cidade} (${uf})`;
}

/**
 * Status da escala do evento a partir das trilhas que contam. Espelha `statusDoEvento` de
 * src/modules/escala/domain/trilha.ts (módulo não importa módulo): devolvida, depois com a líder, depois aprovada só
 * com todas aprovadas, senão em montagem.
 */
function statusDaEscalaDoEvento(trilhas: readonly StatusDaTrilhaDaDemo[]): StatusEscalaDaDemo {
  if (trilhas.includes("DEVOLVIDA")) return "DEVOLVIDA";
  if (trilhas.includes("AGUARDANDO_APROVACAO")) return "AGUARDANDO_APROVACAO";
  if (trilhas.length > 0 && trilhas.every((status) => status === "APROVADA")) return "APROVADA";
  return "RASCUNHO";
}

type EstadoDaTrilha = { status: StatusDaTrilhaDaDemo; liberadaEm: Date; enviadaEm: Date | null; aprovadaEm: Date | null };

type Vaga = { escalaId: string; funcaoId: string | null; horaInicio: string };

type Escalado = {
  convocacaoId: string;
  escalaId: string;
  pessoa: PessoaDaDemo;
  funcaoNome: string | null;
  horaInicio: string;
  deslocamento: Deslocamento;
  precisaHotel: boolean;
  caronaId: string | null;
  trilha: TipoDaTrilhaDaDemo;
};

export function montarPlano(entrada: EntradaDoPlano): PlanoDoSeed {
  const plano: PlanoDoSeed = {
    locais: [],
    escalas: [],
    caronas: [],
    convocacoes: [],
    trilhas: [],
    mensagens: [],
    pedidos: [],
    trechos: [],
    voosPrevistos: [],
    hospedagens: [],
    quartos: [],
    ocupantes: [],
    enquetes: [],
    enquetesEvento: [],
    disponibilidades: [],
    solicitacoes: [],
    itensDeCusto: [],
    deslocamentos: [],
    eventosAlterados: [],
    escalasConfirmadas: [],
  };

  const hoje = entrada.hoje;
  const hojeDia = diaEmSaoPaulo(hoje);
  const desdeDia = diaEmSaoPaulo(entrada.desde);
  const funcaoPorCodigo = new Map(entrada.funcoes.map((funcao) => [funcao.codigo, funcao]));
  const funcaoPorId = new Map(entrada.funcoes.map((funcao) => [funcao.id, funcao]));
  const escalasPorEvento = new Map<string, EscalaExistente[]>();
  for (const escala of entrada.escalas) {
    const lista = escalasPorEvento.get(escala.eventoId) ?? [];
    lista.push(escala);
    escalasPorEvento.set(escala.eventoId, lista);
  }
  const ocupacao = new Map<string, { de: string; ate: string }[]>();
  for (const item of entrada.ocupacoes) {
    const lista = ocupacao.get(item.pessoaId) ?? [];
    lista.push({ de: item.de, ate: item.ate });
    ocupacao.set(item.pessoaId, lista);
  }
  const livre = (pessoaId: string, de: string, ate: string) => !(ocupacao.get(pessoaId) ?? []).some((item) => item.de <= ate && de <= item.ate);
  const ocupar = (pessoaId: string, de: string, ate: string) => {
    const lista = ocupacao.get(pessoaId) ?? [];
    lista.push({ de, ate });
    ocupacao.set(pessoaId, lista);
  };

  /** Nunca depois de hoje, nunca antes do começo do histórico. */
  const carimbo = (instante: Date): string => new Date(Math.min(Math.max(instante.getTime(), PISO_DO_HISTORICO.getTime()), hoje.getTime())).toISOString();
  const jaPassou = (instante: Date): boolean => instante.getTime() <= hoje.getTime();

  const hoteis = new Set<string>();
  const hotelDaCidade = (cidade: string, uf: string): string => {
    const id = idDemo(`hotel:${uf}:${cidade}`);
    if (!hoteis.has(id)) {
      hoteis.add(id);
      plano.locais.push({
        id,
        nome: `Hotel Demonstração ${cidade}`,
        tipo: "HOTEL",
        logradouro: "Rua das Acácias",
        numero: String(100 + (numero(`hotel-numero:${id}`) % 900)),
        bairro: "Centro",
        cidade,
        uf,
        capacidade: 60,
        origem: "EVENTOS",
      });
    }
    return id;
  };

  const eventos = [...entrada.eventos]
    .filter((evento) => diaEmSaoPaulo(evento.inicio) >= desdeDia)
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime() || a.id.localeCompare(b.id));

  /** Quem está na equipe de cada evento, para as respostas de disponibilidade. */
  const equipeDoEvento = new Map<string, string[]>();
  const protocolosDoMes = new Map<string, number>();
  const proximoProtocolo = (dia: string) => {
    const mes = dia.slice(0, 7).replace("-", "");
    const n = (protocolosDoMes.get(mes) ?? 0) + 1;
    protocolosDoMes.set(mes, n);
    return `STF-${mes}-9${String(n).padStart(4, "0")}`;
  };
  let pedidosNumerados = 0;
  const proximaReferencia = () => {
    pedidosNumerados += 1;
    return `SDC-9${String(pedidosNumerados).padStart(5, "0")}`;
  };

  for (const evento of eventos) {
    const diaInicio = diaEmSaoPaulo(evento.inicio);
    const diaFim = diaEmSaoPaulo(evento.fim) < diaInicio ? diaInicio : diaEmSaoPaulo(evento.fim);
    const diasAte = diasEntre(hojeDia, diaInicio);
    const comecou = diaInicio <= hojeDia;
    const masterclass = evento.tipoSigla === "MC";

    const estadoDaTrilha = (tipo: TipoDaTrilhaDaDemo): EstadoDaTrilha | null => {
      const dias = entrada.prazos[tipo];
      const liberacao = somarDias(diaInicio, -dias.liberacao);
      const envio = somarDias(diaInicio, -dias.envio);
      const aprovacao = somarDias(diaInicio, -dias.aprovacao);
      if (hojeDia < liberacao) return null;
      const variacao = numero(`trilha:${evento.id}:${tipo}`) % 12;
      const liberadaEm = instanteEm(liberacao, "09:00");
      const enviadaNoPrazo = instanteEm(somarDias(envio, -1), "16:20");
      const aprovadaNoPrazo = instanteEm(somarDias(aprovacao, -1), "11:40");
      const aprovadaComAtraso = instanteEm(somarDias(aprovacao, 2), "15:10");
      if (comecou) return { status: "APROVADA", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm: variacao === 5 ? aprovadaComAtraso : aprovadaNoPrazo };
      if (hojeDia < envio) return { status: "EM_MONTAGEM", liberadaEm, enviadaEm: null, aprovadaEm: null };
      if (hojeDia < aprovacao) {
        // Uma em doze ainda não foi enviada (envio atrasado) e uma em doze voltou da líder.
        if (variacao === 1) return { status: "EM_MONTAGEM", liberadaEm, enviadaEm: null, aprovadaEm: null };
        if (variacao === 2) return { status: "DEVOLVIDA", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm: null };
        return { status: "AGUARDANDO_APROVACAO", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm: null };
      }
      const diasDepoisDoPrazo = diasEntre(aprovacao, hojeDia);
      // Perto do prazo, uma em doze ainda espera a líder (aprovação atrasada) e uma em doze voltou.
      if (variacao === 3 && diasDepoisDoPrazo <= 10) return { status: "AGUARDANDO_APROVACAO", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm: null };
      if (variacao === 4 && diasDepoisDoPrazo <= 6) return { status: "DEVOLVIDA", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm: null };
      const aprovadaEm = variacao === 5 && jaPassou(aprovadaComAtraso) ? aprovadaComAtraso : aprovadaNoPrazo;
      return { status: "APROVADA", liberadaEm, enviadaEm: enviadaNoPrazo, aprovadaEm };
    };

    let comVoo: EstadoDaTrilha | null = null;
    let semVoo: EstadoDaTrilha | null = null;
    let masterclassConcluida = false;
    if (masterclass) {
      if (diasAte > DIAS_DA_MASTERCLASS) continue;
      // Uma em dez Masterclasses da semana ainda está em montagem.
      masterclassConcluida = comecou || (diasAte <= DIAS_DA_MASTERCLASS_CONCLUIDA && !(numero(`mc:${evento.id}`) % 10 === 0 && diasAte > 2));
    } else {
      comVoo = evento.semVoo || !evento.local ? null : estadoDaTrilha("COM_VOO");
      semVoo = estadoDaTrilha("SEM_VOO");
      if (!comVoo && !semVoo) continue;
    }
    const montagemDaMasterclass = instanteEm(somarDias(diaInicio, -25), "10:00");
    const conclusaoDaMasterclass = instanteEm(somarDias(diaInicio, -8), "17:30");
    const escalaFechada =
      masterclassConcluida || (comVoo !== null && comVoo.status !== "EM_MONTAGEM") || (semVoo !== null && semVoo.status !== "EM_MONTAGEM");
    const confirmadaEm = masterclass ? conclusaoDaMasterclass : ((comVoo?.enviadaEm ?? semVoo?.enviadaEm) ?? null);

    // Vagas: as linhas que a regra já criou; sem nenhuma, a equipe padrão do tipo.
    const vagas: Vaga[] = [];
    const existentes = (escalasPorEvento.get(evento.id) ?? []).slice().sort((a, b) => a.id.localeCompare(b.id));
    if (existentes.length > 0) {
      for (const escala of existentes) {
        for (let n = 0; n < Math.max(escala.vagas, 0); n += 1) vagas.push({ escalaId: escala.id, funcaoId: escala.funcaoId, horaInicio: escala.horaInicio });
        if (escalaFechada && confirmadaEm && escala.confirmadaEm === null) {
          plano.escalasConfirmadas.push({
            id: escala.id,
            antes: { confirmada_em: escala.confirmadaEm, confirmada_por: escala.confirmadaPor },
            depois: { confirmada_em: carimbo(confirmadaEm), confirmada_por: null },
          });
        }
      }
    } else {
      const padrao = EQUIPE_PADRAO[evento.tipoSigla ?? ""] ?? EQUIPE_PADRAO.OUTROS!;
      for (const [codigo, quantidade] of padrao) {
        const funcao = funcaoPorCodigo.get(codigo);
        if (!funcao) continue;
        if (evento.funcoesHabilitadas.length > 0 && !evento.funcoesHabilitadas.includes(codigo)) continue;
        const escalaId = idDemo(`escala:${evento.id}:${codigo}`);
        plano.escalas.push({
          id: escalaId,
          evento_id: evento.id,
          funcao_id: funcao.id,
          data: diaInicio,
          hora_inicio: "08:00",
          hora_fim: "18:00",
          quantidade_vagas: quantidade,
          status: "ABERTA",
          origem: "MANUAL",
          confirmada_em: escalaFechada && confirmadaEm ? carimbo(confirmadaEm) : null,
        });
        for (let n = 0; n < quantidade; n += 1) vagas.push({ escalaId, funcaoId: funcao.id, horaInicio: "08:00" });
      }
    }

    // Quem entra em cada vaga: habilitado na função, livre nos dias do evento e ainda fora desta equipe.
    const ordem = [...entrada.pessoas].sort((a, b) => md5(evento.id + a.id).localeCompare(md5(evento.id + b.id)) || a.id.localeCompare(b.id));
    const naEquipe = new Set<string>();
    const escalados: Escalado[] = [];
    const ufDoEvento = evento.local?.uf ?? null;
    const disponivel = (pessoa: PessoaDaDemo, funcaoId: string | null) =>
      !naEquipe.has(pessoa.id) && (funcaoId === null || pessoa.funcoes.includes(funcaoId)) && livre(pessoa.id, diaInicio, diaFim);
    const daCasa = (pessoa: PessoaDaDemo) => ufDoEvento === null || pessoa.uf === ufDoEvento;

    vagas.forEach((vaga, indice) => {
      const chave = `${evento.id}:${vaga.escalaId}:${indice}`;
      let querDeFora: boolean;
      if (masterclass || !comVoo) querDeFora = false;
      else if (!semVoo) querDeFora = true;
      else querDeFora = numero(`fora:${chave}`) % 3 === 0;
      const comCidade = (pessoa: PessoaDaDemo) => pessoa.cidade !== null && pessoa.uf !== null;
      let candidata: PessoaDaDemo | undefined;
      if (masterclass) {
        // Masterclass: de preferência gente do estado; faltando, quem estiver livre vem de fora por terra.
        candidata = ordem.find((pessoa) => disponivel(pessoa, vaga.funcaoId) && daCasa(pessoa)) ?? ordem.find((pessoa) => disponivel(pessoa, vaga.funcaoId));
      } else {
        candidata = ordem.find((pessoa) => disponivel(pessoa, vaga.funcaoId) && daCasa(pessoa) !== querDeFora && (!querDeFora || comCidade(pessoa)));
        // A outra trilha serve de reserva quando ela também está aberta.
        if (!candidata && comVoo && semVoo) candidata = ordem.find((pessoa) => disponivel(pessoa, vaga.funcaoId) && (daCasa(pessoa) || comCidade(pessoa)));
      }
      if (!candidata) return;
      const trilha: TipoDaTrilhaDaDemo = masterclass ? "SEM_VOO" : daCasa(candidata) ? "SEM_VOO" : "COM_VOO";
      const estado = trilha === "COM_VOO" ? comVoo : semVoo;
      const emMontagem = masterclass ? !masterclassConcluida : (estado ?? { status: "EM_MONTAGEM" }).status === "EM_MONTAGEM";
      // Escala em montagem ainda tem vaga aberta: seis em dez já estão preenchidas.
      if (emMontagem && numero(`montagem:${chave}`) % 10 >= 6) return;

      const sorteio = numero(`deslocamento:${evento.id}:${candidata.id}`) % 10;
      let deslocamento: Deslocamento;
      if (trilha === "COM_VOO") deslocamento = "VOO";
      else if (!daCasa(candidata)) deslocamento = candidata.lugares !== null ? "CARRO_PROPRIO" : "ONIBUS";
      else if (sorteio < 4) deslocamento = candidata.lugares !== null ? "CARRO_PROPRIO" : "UBER";
      else if (sorteio < 6) deslocamento = "CARONA";
      else if (sorteio < 8) deslocamento = "UBER";
      else if (sorteio < 9) deslocamento = "CARRO_IAM";
      else deslocamento = "ONIBUS";
      const outraCidade = evento.local !== null && candidata.cidade !== null && candidata.cidade !== evento.local.cidade;
      const precisaHotel =
        !masterclass && !evento.semHospedagem && evento.local !== null && (deslocamento === "VOO" || (outraCidade && numero(`hotel:${evento.id}:${candidata.id}`) % 3 === 0));

      naEquipe.add(candidata.id);
      ocupar(candidata.id, diaInicio, diaFim);
      escalados.push({
        convocacaoId: idDemo(`conv:${vaga.escalaId}:${candidata.id}`),
        escalaId: vaga.escalaId,
        pessoa: candidata,
        funcaoNome: vaga.funcaoId ? (funcaoPorId.get(vaga.funcaoId)?.nome ?? null) : null,
        horaInicio: vaga.horaInicio,
        deslocamento,
        precisaHotel,
        caronaId: null,
        trilha,
      });
    });

    // Carona: quem vai de carro próprio e tem lugar leva quem marcou carona. Sem motorista, a pessoa vai de Uber.
    const motoristas = escalados.filter((item) => item.deslocamento === "CARRO_PROPRIO" && (item.pessoa.lugares ?? 0) >= 2);
    const lugaresLivres = new Map(motoristas.map((item) => [item.pessoa.id, (item.pessoa.lugares ?? 1) - 1]));
    const caronasCriadas = new Set<string>();
    for (const passageiro of escalados.filter((item) => item.deslocamento === "CARONA")) {
      const motorista = motoristas.find((item) => (lugaresLivres.get(item.pessoa.id) ?? 0) > 0);
      if (!motorista) {
        passageiro.deslocamento = "UBER";
        continue;
      }
      lugaresLivres.set(motorista.pessoa.id, (lugaresLivres.get(motorista.pessoa.id) ?? 0) - 1);
      const caronaId = idDemo(`carona:${evento.id}:${motorista.pessoa.id}`);
      if (!caronasCriadas.has(caronaId)) {
        caronasCriadas.add(caronaId);
        plano.caronas.push({ id: caronaId, evento_id: evento.id, motorista_pessoa_id: motorista.pessoa.id });
      }
      passageiro.caronaId = caronaId;
    }

    // Status da escala do evento, como o sistema resume as trilhas (Masterclass: concluída por quem monta).
    const pessoasDeAviao = escalados.filter((item) => item.trilha === "COM_VOO").length;
    let statusEscala: StatusEscalaDaDemo;
    let aprovadoEm: Date | null = null;
    if (masterclass) {
      statusEscala = masterclassConcluida ? "APROVADA" : "RASCUNHO";
      if (masterclassConcluida) aprovadoEm = conclusaoDaMasterclass;
    } else {
      const queContam: EstadoDaTrilha[] = [];
      const statusDaSemVoo: StatusDaTrilhaDaDemo = semVoo?.status ?? "EM_MONTAGEM";
      queContam.push(semVoo ?? { status: statusDaSemVoo, liberadaEm: hoje, enviadaEm: null, aprovadaEm: null });
      if (comVoo && (pessoasDeAviao > 0 || comVoo.status !== "EM_MONTAGEM")) queContam.push(comVoo);
      statusEscala = statusDaEscalaDoEvento(queContam.map((item) => item.status));
      if (statusEscala === "APROVADA") aprovadoEm = new Date(Math.max(...queContam.map((item) => item.aprovadaEm?.getTime() ?? 0)));
    }
    const comunicavel = statusEscala === "APROVADA";

    // Convocações.
    for (const item of escalados) {
      const estado = item.trilha === "COM_VOO" ? comVoo : semVoo;
      const entrouEm = masterclass ? montagemDaMasterclass : new Date((estado?.liberadaEm ?? hoje).getTime() + (1 + (numero(`entrou:${item.convocacaoId}`) % 3)) * 86_400_000);
      const aprovacaoDaPessoa = masterclass ? (masterclassConcluida ? conclusaoDaMasterclass : null) : (estado?.aprovadaEm ?? null);
      const convidadaEm = aprovacaoDaPessoa && comunicavel ? new Date(aprovacaoDaPessoa.getTime() + 20 * 3_600_000) : null;
      const respondidaEm = convidadaEm && jaPassou(convidadaEm) ? new Date(convidadaEm.getTime() + (3 + (numero(`resposta:${item.convocacaoId}`) % 30)) * 3_600_000) : null;
      plano.convocacoes.push({
        id: item.convocacaoId,
        escala_id: item.escalaId,
        pessoa_id: item.pessoa.id,
        status: "ACEITA",
        deslocamento: item.deslocamento,
        precisa_hotel: item.precisaHotel,
        carona_id: item.caronaId,
        convidada_em: convidadaEm && jaPassou(convidadaEm) ? carimbo(convidadaEm) : null,
        respondida_em: respondidaEm && jaPassou(respondidaEm) ? carimbo(respondidaEm) : null,
        motivo_recusa: null,
        criado_em: carimbo(entrouEm),
      });
    }
    // Em parte dos eventos com a escala aprovada alguém recusou ou saiu: não ocupa vaga, mas aparece no histórico.
    if (comunicavel && aprovadoEm && vagas.length > 0) {
      const saida = numero(`saida:${evento.id}`) % 10;
      // A última vaga é a da função com mais gente habilitada (Staff, na equipe padrão).
      const primeira = vagas[vagas.length - 1]!;
      const quemSaiu = saida < 3 ? ordem.find((pessoa) => disponivel(pessoa, primeira.funcaoId) && daCasa(pessoa)) : undefined;
      if (quemSaiu) {
        const convidadaEm = new Date(aprovadoEm.getTime() + 20 * 3_600_000);
        if (jaPassou(convidadaEm)) {
          plano.convocacoes.push({
            id: idDemo(`conv:${primeira.escalaId}:${quemSaiu.id}`),
            escala_id: primeira.escalaId,
            pessoa_id: quemSaiu.id,
            status: saida === 0 ? "CANCELADA" : "RECUSADA",
            deslocamento: null,
            precisa_hotel: false,
            carona_id: null,
            convidada_em: carimbo(convidadaEm),
            respondida_em: carimbo(new Date(convidadaEm.getTime() + 26 * 3_600_000)),
            motivo_recusa: saida === 0 ? null : "Compromisso pessoal na data",
            criado_em: carimbo(new Date(aprovadoEm.getTime() - 5 * 86_400_000)),
          });
          naEquipe.add(quemSaiu.id);
        }
      }
    }
    equipeDoEvento.set(
      evento.id,
      escalados.map((item) => item.pessoa.id),
    );

    // Trilhas.
    if (!masterclass) {
      for (const [tipo, estado] of [
        ["COM_VOO", comVoo],
        ["SEM_VOO", semVoo],
      ] as const) {
        if (!estado) continue;
        plano.trilhas.push({
          id: idDemo(`trilha:${evento.id}:${tipo}`),
          evento_id: evento.id,
          tipo,
          status: estado.status,
          enviada_em: estado.enviadaEm ? carimbo(estado.enviadaEm) : null,
          aprovada_em: estado.status === "APROVADA" && estado.aprovadaEm ? carimbo(estado.aprovadaEm) : null,
          criado_em: carimbo(estado.liberadaEm),
        });
      }
    }

    // Copies de escalação: evento passado, todas enviadas; evento por vir, parte ainda por enviar.
    let enviadas = 0;
    if (comunicavel && aprovadoEm && entrada.copiar && entrada.modeloDeEscalacaoId) {
      for (const item of escalados) {
        if (!comecou && numero(`copy:${item.convocacaoId}`) % 100 >= 65) continue;
        const enviadaEm = new Date(aprovadoEm.getTime() + (22 + (numero(`copy-hora:${item.convocacaoId}`) % 40)) * 3_600_000);
        if (!jaPassou(enviadaEm)) continue;
        const copy = entrada.copiar(
          {
            evento: {
              codigo: evento.codigo,
              tipoNome: evento.tipoNome,
              dataInicio: diaInicio,
              dataFim: diaFim,
              local: evento.local && { nome: evento.local.nome, cidade: evento.local.cidade },
            },
            pessoa: { sexo: item.pessoa.sexo, funcao: item.funcaoNome, deslocamento: item.deslocamento, horaInicio: item.horaInicio },
          },
          enviadaEm,
        );
        if (!copy.pronta) continue;
        const canal = numero(`canal:${item.convocacaoId}`) % 5 < 3 ? "WHATSAPP" : "COPIADO";
        if (numero(`copy-antiga:${item.convocacaoId}`) % 12 === 0) {
          // Uma em doze foi reenviada: a primeira ficou desatualizada.
          const antiga = carimbo(new Date(enviadaEm.getTime() - 9 * 3_600_000));
          plano.mensagens.push({
            id: idDemo(`msg-antiga:${item.convocacaoId}`),
            convocacao_id: item.convocacaoId,
            modelo_id: entrada.modeloDeEscalacaoId,
            texto: copy.texto,
            dados_hash: sha256(`antiga:${item.convocacaoId}`),
            canal,
            status: "DESATUALIZADA",
            enviada_em: antiga,
            criado_em: antiga,
          });
        }
        plano.mensagens.push({
          id: idDemo(`msg:${item.convocacaoId}`),
          convocacao_id: item.convocacaoId,
          modelo_id: entrada.modeloDeEscalacaoId,
          texto: copy.texto,
          dados_hash: copy.dadosHash,
          canal,
          status: "ENVIADA",
          enviada_em: carimbo(enviadaEm),
          criado_em: carimbo(enviadaEm),
        });
        enviadas += 1;
      }
    }
    if (comunicavel && escalados.length > 0 && enviadas === escalados.length) statusEscala = "COMUNICADA";

    // Status da escala no evento: única alteração em linha que já existia (além da confirmação das vagas).
    const depoisDoEvento: Linha = {
      status_escala: statusEscala,
      aprovado_em: (statusEscala === "APROVADA" || statusEscala === "COMUNICADA") && aprovadoEm ? carimbo(aprovadoEm) : null,
      aprovado_por: null,
    };
    if (evento.statusEscala !== depoisDoEvento.status_escala || evento.aprovadoEm !== depoisDoEvento.aprovado_em || evento.aprovadoPor !== null) {
      plano.eventosAlterados.push({
        id: evento.id,
        antes: { status_escala: evento.statusEscala, aprovado_em: evento.aprovadoEm, aprovado_por: evento.aprovadoPor },
        depois: depoisDoEvento,
      });
    }

    // Voos: trilha com voo aprovada vira pedido para a agência; antes disso é voo previsto.
    const destino = evento.local ? cidadeComUf(evento.local.cidade, evento.local.uf) : null;
    for (const item of escalados) {
      if (item.deslocamento !== "VOO" || !comVoo || !destino || !item.pessoa.cidade || !item.pessoa.uf) continue;
      const origem = cidadeComUf(item.pessoa.cidade, item.pessoa.uf);
      const dataIda = somarDias(diaInicio, -1);
      const dataVolta = somarDias(diaFim, 1);
      const preferenciaIda = PREFERENCIAS[numero(`pref-ida:${item.convocacaoId}`) % PREFERENCIAS.length]!;
      const preferenciaVolta = PREFERENCIAS[numero(`pref-volta:${item.convocacaoId}`) % PREFERENCIAS.length]!;
      const solicitadoEm = comVoo.status === "APROVADA" && comVoo.aprovadaEm ? new Date(comVoo.aprovadaEm.getTime() + 22 * 3_600_000) : null;
      if (!solicitadoEm || !jaPassou(solicitadoEm)) {
        plano.voosPrevistos.push({
          evento_id: evento.id,
          pessoa_id: item.pessoa.id,
          origem_cidade: origem,
          destino_cidade: destino,
          data_ida: dataIda,
          data_volta: dataVolta,
          preferencia_ida: preferenciaIda,
          preferencia_volta: preferenciaVolta,
        });
        continue;
      }

      const sorteio = numero(`voo:${item.convocacaoId}`) % 100;
      type Estado = { situacao: "PEDIDO" | "EMITIDO" | "ALTERADO"; aprovado: boolean; andamento: "EM_ANDAMENTO" | "IMPEDIDO" | null };
      let estado: Estado;
      if (comecou) estado = { situacao: "EMITIDO", aprovado: sorteio < 92, andamento: null };
      else if (diasAte <= 30) {
        if (sorteio < 70) estado = { situacao: "EMITIDO", aprovado: true, andamento: null };
        else if (sorteio < 90) estado = { situacao: "EMITIDO", aprovado: false, andamento: null };
        else if (sorteio < 95) estado = { situacao: "ALTERADO", aprovado: false, andamento: null };
        else estado = { situacao: "PEDIDO", aprovado: false, andamento: "EM_ANDAMENTO" };
      } else if (diasAte <= 60) {
        if (sorteio < 35) estado = { situacao: "EMITIDO", aprovado: true, andamento: null };
        else if (sorteio < 60) estado = { situacao: "EMITIDO", aprovado: false, andamento: null };
        else if (sorteio < 80) estado = { situacao: "PEDIDO", aprovado: false, andamento: "EM_ANDAMENTO" };
        else if (sorteio < 90) estado = { situacao: "PEDIDO", aprovado: false, andamento: null };
        else if (sorteio < 95) estado = { situacao: "PEDIDO", aprovado: false, andamento: "IMPEDIDO" };
        else estado = { situacao: "ALTERADO", aprovado: false, andamento: null };
      } else if (sorteio < 15) estado = { situacao: "EMITIDO", aprovado: false, andamento: null };
      else if (sorteio < 45) estado = { situacao: "PEDIDO", aprovado: false, andamento: "EM_ANDAMENTO" };
      else if (sorteio < 90) estado = { situacao: "PEDIDO", aprovado: false, andamento: null };
      else estado = { situacao: "PEDIDO", aprovado: false, andamento: "IMPEDIDO" };

      let emitidoEm: Date | null = new Date(solicitadoEm.getTime() + (2 + (numero(`emissao:${item.convocacaoId}`) % 8)) * 86_400_000);
      if (estado.situacao !== "PEDIDO" && !jaPassou(emitidoEm)) estado = { situacao: "PEDIDO", aprovado: false, andamento: "EM_ANDAMENTO" };
      if (estado.situacao === "PEDIDO") emitidoEm = null;
      const aprovadoDoVoo = emitidoEm && estado.situacao === "EMITIDO" && estado.aprovado ? new Date(emitidoEm.getTime() + 26 * 3_600_000) : null;
      const andamentoEm = new Date(solicitadoEm.getTime() + 20 * 3_600_000);
      const andamento = estado.andamento && jaPassou(andamentoEm) ? estado.andamento : null;
      const pedidoId = idDemo(`pedido:${evento.id}:${item.pessoa.id}`);
      plano.pedidos.push({
        id: pedidoId,
        referencia: proximaReferencia(),
        tipo: "VOO",
        evento_id: evento.id,
        pessoa_id: item.pessoa.id,
        convocacao_id: item.convocacaoId,
        situacao: estado.situacao,
        valor_centavos: emitidoEm ? 38_000 + (numero(`valor:${pedidoId}`) % 900) * 100 : null,
        solicitado_em: carimbo(solicitadoEm),
        data_solicitacao: diaEmSaoPaulo(new Date(carimbo(solicitadoEm))),
        emitido_em: emitidoEm ? carimbo(emitidoEm) : null,
        data_compra: emitidoEm ? diaEmSaoPaulo(new Date(carimbo(emitidoEm))) : null,
        forma_pagamento: emitidoEm ? "Cartão de crédito" : null,
        aprovado_em: aprovadoDoVoo && jaPassou(aprovadoDoVoo) ? carimbo(aprovadoDoVoo) : null,
        andamento,
        andamento_em: andamento ? carimbo(andamentoEm) : null,
        andamento_motivo: andamento === "IMPEDIDO" ? "Sem assento disponível no horário pedido" : null,
        precisa_hotel: item.precisaHotel,
        criado_em: carimbo(solicitadoEm),
      });
      const [companhia, sigla] = COMPANHIAS[numero(`cia:${pedidoId}`) % COMPANHIAS.length]!;
      const aeroportoDaPessoa = AEROPORTO_DA_UF[item.pessoa.uf] ?? null;
      const aeroportoDoEvento = evento.local ? (AEROPORTO_DA_UF[evento.local.uf] ?? null) : null;
      const aeroportos = emitidoEm && aeroportoDaPessoa && aeroportoDoEvento && aeroportoDaPessoa !== aeroportoDoEvento;
      for (const sentido of ["IDA", "VOLTA"] as const) {
        const ida = sentido === "IDA";
        const data = ida ? dataIda : dataVolta;
        const hora = ["07:10", "13:40", "18:20"][numero(`hora:${pedidoId}:${sentido}`) % 3]!;
        const partida = instanteEm(data, hora);
        plano.trechos.push({
          id: idDemo(`trecho:${pedidoId}:${sentido}`),
          pedido_id: pedidoId,
          sentido,
          origem_cidade: ida ? origem : destino,
          destino_cidade: ida ? destino : origem,
          origem_iata: aeroportos ? (ida ? aeroportoDaPessoa : aeroportoDoEvento) : null,
          destino_iata: aeroportos ? (ida ? aeroportoDoEvento : aeroportoDaPessoa) : null,
          data_desejada: data,
          preferencia_horario: ida ? preferenciaIda : preferenciaVolta,
          companhia: emitidoEm ? companhia : null,
          numero_voo: emitidoEm ? `${sigla}${1000 + (numero(`numero:${pedidoId}:${sentido}`) % 8999)}` : null,
          localizador: emitidoEm ? md5(`localizador:${pedidoId}`).slice(0, 6).toUpperCase() : null,
          partida_em: emitidoEm ? partida.toISOString() : null,
          chegada_em: emitidoEm ? new Date(partida.getTime() + 2 * 3_600_000 + 15 * 60_000).toISOString() : null,
        });
      }
    }

    // Hotel: quem precisa dormir fora, em quartos de dois por sexo. A reserva só existe depois que a agência responde.
    const hospedes = escalados.filter((item) => item.precisaHotel);
    if (hospedes.length > 0 && evento.local && comunicavel && aprovadoEm) {
      const solicitadoEm = new Date(aprovadoEm.getTime() + 24 * 3_600_000);
      if (jaPassou(solicitadoEm)) {
        const reservadoEm = new Date(solicitadoEm.getTime() + (3 + (numero(`reserva:${evento.id}`) % 6)) * 86_400_000);
        const reservado = (comecou || diasAte <= 25) && jaPassou(reservadoEm);
        const pedidoId = idDemo(`pedido-hotel:${evento.id}`);
        const hospedagemId = idDemo(`hosp:${evento.id}`);
        const diaria = 26_000 + (numero(`diaria:${evento.id}`) % 16) * 1_000;
        const porSexo = new Map<string, Escalado[]>();
        for (const hospede of hospedes) {
          const chave = hospede.pessoa.sexo ?? "-";
          porSexo.set(chave, [...(porSexo.get(chave) ?? []), hospede]);
        }
        let quartosDoEvento = 0;
        for (const chave of [...porSexo.keys()].sort()) {
          const grupo = porSexo.get(chave)!;
          for (let i = 0; i < grupo.length; i += 2) {
            quartosDoEvento += 1;
            const quartoId = idDemo(`quarto:${evento.id}:${quartosDoEvento}`);
            plano.quartos.push({
              id: quartoId,
              hospedagem_id: hospedagemId,
              nome: `Quarto ${quartosDoEvento}`,
              capacidade: 2,
              sexo: chave === "-" ? null : chave,
              valor_diaria_centavos: reservado ? diaria : null,
            });
            for (const hospede of grupo.slice(i, i + 2)) {
              plano.ocupantes.push({ quarto_id: quartoId, convocacao_id: hospede.convocacaoId, evento_id: evento.id, pessoa_id: hospede.pessoa.id });
            }
          }
        }
        const checkIn = somarDias(diaInicio, -1);
        const checkOut = somarDias(diaFim, 1);
        const andamentoEm = new Date(solicitadoEm.getTime() + 18 * 3_600_000);
        const emAndamento = !reservado && jaPassou(andamentoEm) && numero(`hotel-andamento:${evento.id}`) % 2 === 0;
        plano.pedidos.push({
          id: pedidoId,
          referencia: proximaReferencia(),
          tipo: "HOSPEDAGEM",
          evento_id: evento.id,
          pessoa_id: null,
          convocacao_id: null,
          situacao: reservado ? "EMITIDO" : "PEDIDO",
          valor_centavos: reservado ? diaria * quartosDoEvento * Math.max(diasEntre(checkIn, checkOut), 1) : null,
          solicitado_em: carimbo(solicitadoEm),
          data_solicitacao: diaEmSaoPaulo(new Date(carimbo(solicitadoEm))),
          emitido_em: reservado ? carimbo(reservadoEm) : null,
          data_compra: reservado ? diaEmSaoPaulo(new Date(carimbo(reservadoEm))) : null,
          forma_pagamento: reservado ? "Faturado" : null,
          aprovado_em: null,
          andamento: emAndamento ? "EM_ANDAMENTO" : null,
          andamento_em: emAndamento ? carimbo(andamentoEm) : null,
          andamento_motivo: null,
          precisa_hotel: false,
          criado_em: carimbo(solicitadoEm),
        });
        plano.hospedagens.push({
          id: hospedagemId,
          evento_id: evento.id,
          local_id: reservado ? hotelDaCidade(evento.local.cidade, evento.local.uf) : null,
          pedido_id: pedidoId,
          check_in: checkIn,
          check_out: checkOut,
          numero_reserva: reservado ? `RES${String(100_000 + (numero(`reserva-numero:${evento.id}`) % 899_999))}` : null,
          criado_em: carimbo(solicitadoEm),
        });
      }
    }
    // Custos: depois do evento, três em quatro mandam a solicitação; auditoria e financeiro andam conforme a idade.
    if (entrada.custear && comunicavel && diaFim < hojeDia) {
      for (const item of escalados) {
        if (numero(`custo:${item.convocacaoId}`) % 100 >= 75) continue;
        const criadaEm = instanteEm(somarDias(diaFim, 1 + (numero(`custo-dia:${item.convocacaoId}`) % 4)), ["09:15", "12:40", "20:05"][numero(`custo-hora:${item.convocacaoId}`) % 3]!);
        if (!jaPassou(criadaEm)) continue;
        const semente = numero(`rota:${item.convocacaoId}`);
        const deCarro = item.deslocamento === "CARRO_PROPRIO" && evento.local !== null && item.pessoa.cidade !== null && item.pessoa.uf !== null;
        const mesmaCidade = deCarro && item.pessoa.cidade === evento.local!.cidade && item.pessoa.uf === evento.local!.uf;
        const viagem: ViagemDaDemo | null = deCarro
          ? {
              km: mesmaCidade ? 12 + (semente % 30) : 60 + (semente % 240),
              idaVolta: true,
              // Um em vinte e cinco declara consumo baixo demais: aparece como alerta na auditoria.
              consumoKmL: semente % 25 === 0 ? 6 : 9.5 + (semente % 8) * 0.5,
              pedagioCentavos: mesmaCidade ? 0 : (semente % 5) * 580,
            }
          : null;
        const custo = entrada.custear({
          tipoEventoId: evento.tipoEventoId ?? null,
          uf: evento.local?.uf ?? null,
          data: diaInicio,
          dias: diasEntre(diaInicio, diaFim) + 1,
          horas: Math.min(10, Math.max(3, Math.round((evento.fim.getTime() - evento.inicio.getTime()) / 3_600_000))),
          viagem,
        });
        if (custo.totalCentavos <= 0) continue;
        const solicitacaoId = idDemo(`custo:${evento.id}:${item.pessoa.id}`);
        const sorteio = numero(`auditoria:${solicitacaoId}`) % 100;
        const auditadoEm = new Date(criadaEm.getTime() + (2 + (sorteio % 4)) * 86_400_000);
        let auditoria: "PENDENTE" | "APROVADO" | "REPROVADO" = "PENDENTE";
        let financeiro: "AGUARDANDO_AUDITORIA" | "AGUARDANDO_PAGAMENTO" | "PENDENTE_CADASTRO" | "PAGO" = "AGUARDANDO_AUDITORIA";
        let parecer: string | null = null;
        let pagoEm: string | null = null;
        if (jaPassou(auditadoEm) && sorteio < 93) {
          if (sorteio < 8) {
            auditoria = "REPROVADO";
            parecer = "Comprovante ilegível. Envie de novo, por favor.";
          } else {
            auditoria = "APROVADO";
            financeiro = "AGUARDANDO_PAGAMENTO";
            if (custo.nivel === "CRITICO") parecer = "Consumo conferido com a pessoa: carro antigo.";
            const pagamento = somarDias(diaEmSaoPaulo(auditadoEm), 4 + (sorteio % 6));
            if (pagamento <= hojeDia) {
              if (sorteio % 20 === 9) financeiro = "PENDENTE_CADASTRO";
              else {
                financeiro = "PAGO";
                pagoEm = pagamento;
              }
            }
          }
        }
        plano.solicitacoes.push({
          id: solicitacaoId,
          protocolo: proximoProtocolo(diaEmSaoPaulo(criadaEm)),
          evento_id: evento.id,
          pessoa_id: item.pessoa.id,
          convocacao_id: item.convocacaoId,
          status_auditoria: auditoria,
          status_financeiro: financeiro,
          total_centavos: custo.totalCentavos,
          nivel_excecao: custo.nivel,
          parecer,
          auditado_em: auditoria === "PENDENTE" ? null : carimbo(auditadoEm),
          pago_em: pagoEm,
          criado_em: carimbo(criadaEm),
        });
        custo.itens.forEach((linha, indice) => {
          plano.itensDeCusto.push({
            id: idDemo(`custo-item:${solicitacaoId}:${indice}`),
            solicitacao_id: solicitacaoId,
            categoria: linha.categoria,
            regra_custo_id: linha.regraCustoId,
            descricao: linha.descricao,
            quantidade: linha.quantidade,
            valor_centavos: linha.valorCentavos,
            criado_em: carimbo(criadaEm),
          });
        });
        if (viagem && custo.viagem && evento.local && item.pessoa.cidade && item.pessoa.uf) {
          plano.deslocamentos.push({
            id: idDemo(`custo-viagem:${solicitacaoId}`),
            solicitacao_id: solicitacaoId,
            ordem: 1,
            origem: cidadeComUf(item.pessoa.cidade, item.pessoa.uf),
            destino: cidadeComUf(evento.local.cidade, evento.local.uf),
            ida_volta: viagem.idaVolta,
            km: viagem.km,
            consumo_km_l: viagem.consumoKmL,
            preco_litro_centavos: custo.viagem.precoLitroCentavos,
            combustivel_centavos: custo.viagem.combustivelCentavos,
            pedagio_centavos: custo.viagem.pedagioCentavos,
            depreciacao_centavos: custo.viagem.depreciacaoCentavos,
            total_centavos: custo.viagem.totalCentavos,
            nivel_excecao: custo.viagem.nivel,
            criado_em: carimbo(criadaEm),
          });
        }
      }
    }
  }

  // Disponibilidade: uma enquete por mês de eventos, aberta 45 dias antes do dia 1º, com a equipe e mais alguns respondendo.
  const eventosPorMes = new Map<string, EventoDaDemo[]>();
  for (const evento of eventos) {
    const mes = diaEmSaoPaulo(evento.inicio).slice(0, 7);
    eventosPorMes.set(mes, [...(eventosPorMes.get(mes) ?? []), evento]);
  }
  for (const mes of [...eventosPorMes.keys()].sort()) {
    const abertura = instanteEm(somarDias(`${mes}-01`, -ANTECEDENCIA_DA_ENQUETE), "09:30");
    if (!jaPassou(abertura) || abertura.getTime() < PISO_DO_HISTORICO.getTime()) continue;
    const fechaEm = instanteEm(somarDias(`${mes}-01`, -ANTECEDENCIA_DA_ENQUETE + DIAS_DA_ENQUETE), "23:59");
    const enqueteId = idDemo(`enquete:${mes}`);
    const [ano, numeroDoMes] = mes.split("-").map(Number);
    plano.enquetes.push({
      id: enqueteId,
      titulo: `Disponibilidade de ${MESES[(numeroDoMes ?? 1) - 1]} de ${ano}`,
      fecha_em: fechaEm.toISOString(),
      criado_em: abertura.toISOString(),
    });
    const aberta = !jaPassou(fechaEm);
    for (const evento of eventosPorMes.get(mes)!) {
      plano.enquetesEvento.push({ enquete_id: enqueteId, evento_id: evento.id });
      const equipe = new Set(equipeDoEvento.get(evento.id) ?? []);
      const extras = [...entrada.pessoas]
        .filter((pessoa) => !equipe.has(pessoa.id))
        .sort((a, b) => md5(`enquete:${evento.id}${a.id}`).localeCompare(md5(`enquete:${evento.id}${b.id}`)) || a.id.localeCompare(b.id))
        .slice(0, RESPOSTAS_EXTRAS);
      const respostas = [
        ...entrada.pessoas.filter((pessoa) => equipe.has(pessoa.id)).map((pessoa) => ({ pessoaId: pessoa.id, disponivel: true })),
        ...extras.map((pessoa) => ({ pessoaId: pessoa.id, disponivel: numero(`disponivel:${evento.id}:${pessoa.id}`) % 3 !== 0 })),
      ];
      for (const resposta of respostas) {
        const respondidoEm = new Date(abertura.getTime() + (2 + (numero(`respondeu:${evento.id}:${resposta.pessoaId}`) % (DIAS_DA_ENQUETE * 24 - 4))) * 3_600_000);
        // Enquete ainda aberta: só quem já respondeu até hoje.
        if (!jaPassou(respondidoEm) || (aberta && numero(`pendente:${evento.id}:${resposta.pessoaId}`) % 4 === 0)) continue;
        plano.disponibilidades.push({
          enquete_id: enqueteId,
          evento_id: evento.id,
          pessoa_id: resposta.pessoaId,
          disponivel: resposta.disponivel,
          respondido_em: respondidoEm.toISOString(),
        });
      }
    }
  }

  return plano;
}
