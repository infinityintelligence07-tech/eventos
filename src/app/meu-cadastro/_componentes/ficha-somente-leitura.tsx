import type { ReactNode } from "react";

// Dados que a consulta da ficha já traz (nome, e-mail, telefone e o que o time confirma). Não entram no formulário.

export type DadosSomenteLeitura = {
  nomeSocial: string | null;
  nomeCompleto: string | null;
  email: string | null;
  telefone: string | null;
  possuiCamiseta: boolean | null;
  fezConfronto: boolean | null;
  temCnpj: boolean | null;
};

function informado(valor: string | null): string {
  const limpo = valor?.trim();
  return limpo ? limpo : "não informado";
}

function simOuNao(valor: boolean | null): string {
  if (valor === null) return "não informado";
  return valor ? "Sim" : "Não";
}

function Campo({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }) {
  return (
    <div>
      <dt id={id}>{rotulo}</dt>
      <dd aria-labelledby={id}>{children}</dd>
    </div>
  );
}

function Confirmado({ valor }: { valor: boolean | null }) {
  return (
    <>
      {simOuNao(valor)}
      <span className="cadastro-ajuda"> confirmado pelo time</span>
    </>
  );
}

export function FichaSomenteLeitura({ dados }: { dados: DadosSomenteLeitura }) {
  return (
    <section className="cadastro-leitura" aria-label="Dados da sua ficha">
      <h2>Seus dados</h2>
      <dl>
        <Campo id="cadastro-nome-social" rotulo="Nome social">
          {informado(dados.nomeSocial)}
        </Campo>
        <Campo id="cadastro-nome-completo" rotulo="Nome completo">
          {informado(dados.nomeCompleto)}
        </Campo>
        <Campo id="cadastro-email" rotulo="E-mail">
          {informado(dados.email)}
        </Campo>
        <Campo id="cadastro-telefone" rotulo="Telefone">
          {informado(dados.telefone)}
        </Campo>
      </dl>
      <h2>Confirmado pelo time</h2>
      <dl>
        <Campo id="cadastro-possui-camiseta" rotulo="Já tem a camiseta do staff">
          <Confirmado valor={dados.possuiCamiseta} />
        </Campo>
        <Campo id="cadastro-fez-confronto" rotulo="Fez o Confronto">
          <Confirmado valor={dados.fezConfronto} />
        </Campo>
        <Campo id="cadastro-tem-cnpj" rotulo="Tem CNPJ">
          <Confirmado valor={dados.temCnpj} />
        </Campo>
      </dl>
    </section>
  );
}
