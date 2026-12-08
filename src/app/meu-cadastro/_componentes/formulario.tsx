"use client";

import { type FormEvent, startTransition, useActionState, useEffect, useRef, useState } from "react";

import { CaixaDeMarcar } from "@/app/(time)/_componentes/ui/campo";
import { descritoDoGrupo, textoNoCadastroAgora } from "@/app/(time)/_componentes/ui/grupo-sim-nao";
import { Seletor } from "@/app/(time)/_componentes/ui/seletor";

import { type ResultadoDoMeuCadastro, salvarMeuCadastroAcao } from "../acoes";

export type ValoresDoMeuCadastro = {
  poloCodigo: string | null;
  sexo: string | null;
  camisetaModelo: string | null;
  camisetaTamanho: string | null;
  funcoes: { funcaoId: string; nivel: "TRAINEE" | "HABILITADO" }[];
  cep: string | null;
  cidade: string | null;
  uf: string | null;
  temLocalizacao: boolean;
  veiculo: { lugares: number; consumoKmL: number | null } | null;
  possuiCamiseta: boolean | null;
  fezConfronto: boolean | null;
  temCnpj: boolean | null;
};

export type OpcoesDoMeuCadastro = { polos: { codigo: string; nome: string }[]; funcoes: { id: string; nome: string }[] };

const AVISO_DA_LOCALIZACAO: Record<string, string> = {
  CALCULADA: "Localização calculada pelo endereço.",
  APROXIMADA: "Localização aproximada pelo CEP. Se puder, confira rua e número e salve de novo.",
  MANTIDA: "Localização anterior mantida (para recalcular, preencha rua e número).",
  SEM_ENDERECO: "Falta a localização: preencha rua e número (ou pelo menos o CEP) e salve de novo.",
  NAO_ENCONTRADA: "Não achamos esse endereço no mapa. Confira rua, número e CEP e salve de novo.",
  INDISPONIVEL: "O mapa não respondeu agora. O resto foi salvo; tente salvar de novo mais tarde para calcular a localização.",
};

const BOOLEANOS = ["possuiCamiseta", "fezConfronto", "temCnpj"] as const;

function codigoDoBooleano(valor: boolean | null): "true" | "false" | "null" {
  if (valor === true) return "true";
  if (valor === false) return "false";
  return "null";
}

function aceitoNoFormulario(form: HTMLFormElement, campo: (typeof BOOLEANOS)[number], atual: boolean | null): boolean | null {
  const depois = form.elements.namedItem(`${campo}[depois]`);
  const marcado = depois instanceof RadioNodeList ? depois.value : "";
  if (marcado === "true") return true;
  if (marcado === "false") return false;
  return atual;
}

const MODELOS_DE_CAMISETA = [
  { valor: "CAMISETA", rotulo: "Camiseta" },
  { valor: "BABY_LOOK", rotulo: "Baby look" },
];
const TAMANHOS_DE_CAMISETA = ["PP", "P", "M", "G", "GG", "XG", "G1"].map((tamanho) => ({ valor: tamanho, rotulo: tamanho }));

export function GrupoSimNao({
  nome,
  rotulo,
  valor,
  ajuda,
  erro,
  nota,
  antes = valor,
}: {
  nome: string;
  rotulo: string;
  valor: boolean | null;
  ajuda: string;
  erro?: string;
  nota?: boolean | null;
  antes?: boolean | null;
}) {
  const estado = nota !== undefined ? textoNoCadastroAgora(nota) : valor === null ? "não informado" : "";
  return (
    <fieldset aria-describedby={descritoDoGrupo(nome, erro !== undefined)} aria-invalid={erro ? true : undefined}>
      <legend>{rotulo}</legend>
      <p id={`${nome}-estado`} className="cadastro-ajuda" hidden={estado === "" ? true : undefined}>
        {estado}
      </p>
      <input type="hidden" name={`${nome}[antes]`} value={codigoDoBooleano(antes)} />
      <div className="cadastro-opcoes">
        {(
          [
            ["true", "Sim"],
            ["false", "Não"],
          ] as const
        ).map(([opcao, texto]) => (
          <CaixaDeMarcar key={opcao} type="radio" moldura="entrada" name={`${nome}[depois]`} value={opcao} rotulo={texto} defaultChecked={valor === (opcao === "true")} />
        ))}
      </div>
      <p id={`${nome}-ajuda`} className="cadastro-ajuda">
        {ajuda}
      </p>
      {erro && (
        <p id={`${nome}-erro`} className="cadastro-erro" role="alert">
          {erro}
        </p>
      )}
    </fieldset>
  );
}

function Erro({ erros, campo }: { erros?: Record<string, string>; campo: string }) {
  return erros?.[campo] ? (
    <span className="cadastro-erro" role="alert">
      {erros[campo]}
    </span>
  ) : null;
}

export function FormularioDoMeuCadastro({ valores, opcoes }: { valores: ValoresDoMeuCadastro; opcoes: OpcoesDoMeuCadastro }) {
  const [resultado, enviar, enviando] = useActionState<ResultadoDoMeuCadastro, FormData>(salvarMeuCadastroAcao, null);
  const formRef = useRef<HTMLFormElement>(null);
  const alertaRef = useRef<HTMLParagraphElement>(null);
  const [notas, setNotas] = useState<Partial<Record<"possuiCamiseta" | "fezConfronto" | "temCnpj", boolean | null>>>({});
  const [antes, setAntes] = useState({
    possuiCamiseta: valores.possuiCamiseta,
    fezConfronto: valores.fezConfronto,
    temCnpj: valores.temCnpj,
  });
  const [mostrado, setMostrado] = useState(antes);
  const [temCarro, setTemCarro] = useState(valores.veiculo ? "SIM" : "NAO");
  const [endereco, setEndereco] = useState({ cep: valores.cep ?? "", logradouro: "", bairro: "", cidade: valores.cidade ?? "", uf: valores.uf ?? "" });
  const erros = resultado && !resultado.ok ? resultado.erros : undefined;
  const habilitadas = new Set(valores.funcoes.filter((funcao) => funcao.nivel === "HABILITADO").map((funcao) => funcao.funcaoId));

  const antesVisto = useRef(antes);
  antesVisto.current = antes;

  useEffect(() => {
    if (!resultado) return;
    if (resultado.ok) {
      const form = formRef.current;
      if (form) {
        const aceitos = {
          possuiCamiseta: aceitoNoFormulario(form, "possuiCamiseta", antesVisto.current.possuiCamiseta),
          fezConfronto: aceitoNoFormulario(form, "fezConfronto", antesVisto.current.fezConfronto),
          temCnpj: aceitoNoFormulario(form, "temCnpj", antesVisto.current.temCnpj),
        };
        setAntes(aceitos);
        setMostrado(aceitos);
      }
      setNotas({});
      return;
    }
    if (resultado.codigo !== "CONFLITO" || !resultado.atuais) return;
    const atuais = resultado.atuais;
    const anterior = antesVisto.current;
    const notasNovas: Partial<Record<(typeof BOOLEANOS)[number], boolean | null>> = {};
    let mudou = false;
    for (const campo of BOOLEANOS) {
      if (atuais[campo] !== anterior[campo]) {
        mudou = true;
        notasNovas[campo] = atuais[campo];
      }
    }
    if (mudou) {
      setAntes({ ...anterior, ...atuais });
      setNotas((notasAtuais) => ({ ...notasAtuais, ...notasNovas }));
    }
    alertaRef.current?.focus();
  }, [resultado]);
  const marcadas = new Set(valores.funcoes.map((funcao) => funcao.funcaoId));

  function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const form = evento.currentTarget;
    const religar: HTMLInputElement[] = [];
    for (const campo of BOOLEANOS) {
      const antes = form.elements.namedItem(`${campo}[antes]`);
      const depois = form.elements.namedItem(`${campo}[depois]`);
      const marcado = depois instanceof RadioNodeList ? depois.value : "";
      const semResposta = marcado === "";
      const igual = antes instanceof HTMLInputElement && (semResposta ? antes.value === "null" : antes.value === marcado);
      if (igual && antes instanceof HTMLInputElement) {
        antes.disabled = true;
        religar.push(antes);
        for (const radio of form.querySelectorAll<HTMLInputElement>(`input[name="${campo}[depois]"]`)) {
          radio.disabled = true;
          religar.push(radio);
        }
      }
    }
    const dados = new FormData(form);
    for (const campo of religar) campo.disabled = false;
    startTransition(() => enviar(dados));
  }

  // ViaCEP no navegador: só completa os campos; quem vale é o que a pessoa enviar.
  async function buscarCep(valor: string) {
    const cep = valor.replace(/\D/g, "");
    if (cep.length !== 8) return;
    try {
      const resposta = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const dados = (await resposta.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (dados.erro) return;
      setEndereco((atual) => ({
        ...atual,
        logradouro: dados.logradouro || atual.logradouro,
        bairro: dados.bairro || atual.bairro,
        cidade: dados.localidade || atual.cidade,
        uf: dados.uf || atual.uf,
      }));
    } catch {
      // Sem internet ou ViaCEP fora: a pessoa digita.
    }
  }

  return (
    <form ref={formRef} onSubmit={aoEnviar} className="cadastro-form" noValidate>
      <fieldset>
        <legend>Onde você atua</legend>
        <div className="login-campo">
          <label htmlFor="cadastro-polo">Polo</label>
          <Seletor
            id="cadastro-polo"
            nome="poloCodigo"
            rotulo="Polo"
            moldura="entrada"
            marcador="Escolha o seu polo"
            valorInicial={valores.poloCodigo ?? ""}
            opcoes={opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: `${polo.nome} (${polo.codigo})` }))}
            aria-required
            aria-invalid={erros?.poloCodigo ? true : undefined}
          />
          <Erro erros={erros} campo="poloCodigo" />
        </div>
      </fieldset>

      <fieldset>
        <legend>Sobre você</legend>
        <div className="login-campo">
          <span>Sexo (para quarto de hotel e mensagens)</span>
          <div className="cadastro-opcoes">
            {[
              ["F", "Feminino"],
              ["M", "Masculino"],
            ].map(([valor, rotulo]) => (
              <label key={valor} className="cadastro-opcao">
                <input type="radio" name="sexo" value={valor} defaultChecked={valores.sexo === valor} required />
                {rotulo}
              </label>
            ))}
          </div>
          <Erro erros={erros} campo="sexo" />
        </div>
      </fieldset>

      <fieldset>
        <legend>Camiseta</legend>
        <div className="cadastro-duas-colunas">
          <div className="login-campo">
            <label htmlFor="cadastro-camiseta-modelo">Modelo da camiseta</label>
            <Seletor
              id="cadastro-camiseta-modelo"
              nome="camisetaModelo"
              rotulo="Modelo da camiseta"
              moldura="entrada"
              marcador="Escolha"
              valorInicial={valores.camisetaModelo ?? ""}
              opcoes={MODELOS_DE_CAMISETA}
              aria-invalid={erros?.camisetaModelo ? true : undefined}
            />
            <Erro erros={erros} campo="camisetaModelo" />
          </div>
          <div className="login-campo">
            <label htmlFor="cadastro-camiseta-tamanho">Tamanho</label>
            <Seletor
              id="cadastro-camiseta-tamanho"
              nome="camisetaTamanho"
              rotulo="Tamanho"
              moldura="entrada"
              marcador="Escolha"
              valorInicial={valores.camisetaTamanho ?? ""}
              opcoes={TAMANHOS_DE_CAMISETA}
              aria-invalid={erros?.camisetaTamanho ? true : undefined}
            />
            <Erro erros={erros} campo="camisetaTamanho" />
          </div>
        </div>
        <GrupoSimNao
          key={`possuiCamiseta-${codigoDoBooleano(mostrado.possuiCamiseta)}`}
          nome="possuiCamiseta"
          rotulo="Já tem a camiseta do staff?"
          valor={mostrado.possuiCamiseta}
          antes={antes.possuiCamiseta}
          ajuda="O time também pode corrigir esta informação."
          erro={erros?.possuiCamiseta}
          nota={"possuiCamiseta" in notas ? notas.possuiCamiseta : undefined}
        />
      </fieldset>

      <fieldset>
        <legend>Confronto e CNPJ</legend>
        <GrupoSimNao
          key={`fezConfronto-${codigoDoBooleano(mostrado.fezConfronto)}`}
          nome="fezConfronto"
          rotulo="Fez o Confronto?"
          valor={mostrado.fezConfronto}
          antes={antes.fezConfronto}
          ajuda="O time também pode corrigir esta informação."
          erro={erros?.fezConfronto}
          nota={"fezConfronto" in notas ? notas.fezConfronto : undefined}
        />
        <GrupoSimNao
          key={`temCnpj-${codigoDoBooleano(mostrado.temCnpj)}`}
          nome="temCnpj"
          rotulo="Tem CNPJ?"
          valor={mostrado.temCnpj}
          antes={antes.temCnpj}
          ajuda="Só diga se tem. Não digite o número aqui."
          erro={erros?.temCnpj}
          nota={"temCnpj" in notas ? notas.temCnpj : undefined}
        />
      </fieldset>

      <fieldset>
        <legend>Sua função</legend>
        <p className="cadastro-ajuda">O time confirma. As já confirmadas aparecem travadas.</p>
        <div className="cadastro-funcoes">
          {opcoes.funcoes.map((funcao) => (
            <label key={funcao.id} className="cadastro-opcao">
              <input type="checkbox" name="funcoes" value={funcao.id} defaultChecked={marcadas.has(funcao.id)} disabled={habilitadas.has(funcao.id)} />
              <span>
                {funcao.nome}
                {habilitadas.has(funcao.id) && <small> · confirmada</small>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Onde você mora</legend>
        <p className="cadastro-ajuda">
          Usado só para calcular distância, carona e deslocamento. Rua e número não ficam guardados: viram um ponto no mapa.
          {valores.temLocalizacao ? " Já temos a sua localização; preencha de novo só se mudou." : ""}
        </p>
        <label className="login-campo">
          <span>CEP</span>
          <input
            name="cep"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={9}
            value={endereco.cep}
            onChange={(evento) => setEndereco({ ...endereco, cep: evento.target.value })}
            onBlur={(evento) => void buscarCep(evento.target.value)}
          />
          <Erro erros={erros} campo="cep" />
        </label>
        <label className="login-campo">
          <span>Rua</span>
          <input name="logradouro" autoComplete="address-line1" maxLength={150} value={endereco.logradouro} onChange={(evento) => setEndereco({ ...endereco, logradouro: evento.target.value })} />
        </label>
        <div className="cadastro-duas-colunas">
          <label className="login-campo">
            <span>Número</span>
            <input name="numero" inputMode="numeric" maxLength={20} />
          </label>
          <label className="login-campo">
            <span>Bairro</span>
            <input name="bairro" maxLength={80} value={endereco.bairro} onChange={(evento) => setEndereco({ ...endereco, bairro: evento.target.value })} />
          </label>
        </div>
        <div className="cadastro-duas-colunas">
          <label className="login-campo">
            <span>Cidade</span>
            <input name="cidade" autoComplete="address-level2" maxLength={80} value={endereco.cidade} onChange={(evento) => setEndereco({ ...endereco, cidade: evento.target.value })} />
            <Erro erros={erros} campo="cidade" />
          </label>
          <label className="login-campo">
            <span>UF</span>
            <input name="uf" autoComplete="address-level1" maxLength={2} value={endereco.uf} onChange={(evento) => setEndereco({ ...endereco, uf: evento.target.value.toUpperCase() })} />
            <Erro erros={erros} campo="uf" />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Carro</legend>
        <div className="cadastro-opcoes">
          {(
            [
              ["SIM", "Tenho carro e posso levar gente"],
              ["NAO", "Não tenho / não vou de carro"],
            ] as const
          ).map(([valor, rotulo]) => (
            <label key={valor} className="cadastro-opcao">
              <input type="radio" name="temCarro" value={valor} checked={temCarro === valor} onChange={() => setTemCarro(valor)} />
              {rotulo}
            </label>
          ))}
        </div>
        {temCarro === "SIM" && (
          <div className="cadastro-duas-colunas">
            <label className="login-campo">
              <span>Lugares para passageiros</span>
              <input name="lugares" type="number" min={1} max={8} defaultValue={valores.veiculo?.lugares ?? ""} />
              <Erro erros={erros} campo="lugares" />
            </label>
            <label className="login-campo">
              <span>Consumo (km/l)</span>
              <input name="consumoKmL" inputMode="decimal" placeholder="ex.: 10,5" defaultValue={valores.veiculo?.consumoKmL?.toString().replace(".", ",") ?? ""} />
              <Erro erros={erros} campo="consumoKmL" />
            </label>
          </div>
        )}
      </fieldset>

      {resultado && (
        <p ref={alertaRef} tabIndex={-1} className={resultado.ok ? "cadastro-ok" : "login-error"} role={resultado.ok ? "status" : "alert"}>
          {resultado.ok ? `Cadastro salvo. ${AVISO_DA_LOCALIZACAO[resultado.localizacao] ?? ""}` : resultado.mensagem}
        </p>
      )}
      <button type="submit" className="login-submit" disabled={enviando} aria-disabled={enviando || undefined} aria-busy={enviando || undefined}>
        {enviando ? "Salvando…" : "Salvar meu cadastro"}
      </button>
    </form>
  );
}
