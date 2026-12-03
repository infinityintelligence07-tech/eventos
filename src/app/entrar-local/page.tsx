import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { entradaLocalLiberada, situacaoDoAtor } from "@/app/(time)/_servidor/usuario-atual";
import { modoDeTeste } from "@/core/ambiente";
import { listarSdcLocais, listarUsuariosLocais, rotuloDoPerfil, type UsuarioLocal } from "@/core/auth";
import { bancoParaLeitura } from "@/fluxos/_base";

import { MolduraDeEntrada } from "../login/_componentes/moldura";
import { entrarComo } from "./acoes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrar como" };

function OpcaoDeUsuario({ usuario, atual }: { usuario: UsuarioLocal; atual: boolean }) {
  const perfis = usuario.perfis.map(rotuloDoPerfil).join(" · ");
  return (
    <form action={entrarComo}>
      <input type="hidden" name="usuarioId" value={usuario.usuarioId} />
      <button type="submit" className="login-app" aria-current={atual ? "true" : undefined}>
        <strong>{usuario.nome}</strong>
        <small>
          {usuario.email}
          {perfis ? ` · ${perfis}` : ""}
        </small>
        <span className="login-app-cta">{atual ? "Você está como esta pessoa · entrar de novo" : "Entrar como esta pessoa"}</span>
      </button>
    </form>
  );
}

/**
 * Seletor do modo local (docs/09 L6) e do ambiente de teste (docs/11). Não existe fora deles nem com alguma trava do
 * banco fechada.
 */
export default async function PaginaEntrarLocal({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (!(await entradaLocalLiberada())) notFound();
  const [{ erro }, usuarios, daSdc, atual] = await Promise.all([
    searchParams,
    bancoParaLeitura().then(listarUsuariosLocais),
    bancoParaLeitura().then(listarSdcLocais),
    situacaoDoAtor(),
  ]);
  const atualId = atual.situacao === "OK" ? atual.ator.usuarioId : atual.situacao === "SDC" ? atual.sdc.acessoSdcId : null;
  const comPerfil = usuarios.filter((usuario) => usuario.perfis.length > 0);
  const semPerfil = usuarios.filter((usuario) => usuario.perfis.length === 0);
  const teste = modoDeTeste();
  const comandoDoBanco = teste ? "npm run banco:teste" : "npm run banco:local";

  return (
    <MolduraDeEntrada>
      <h1>Entrar como</h1>
      <p className="login-lead">
        {teste
          ? "Ambiente de teste: pessoas fictícias e banco separado. Escolha com qual papel entrar; nada daqui vai para o sistema de verdade."
          : "Versão local, sem Google: escolha um usuário de teste do banco local."}
      </p>
      {erro && (
        <p className="login-error" role="alert">
          Esse usuário não está ativo no banco {teste ? "de teste" : "local"}. Escolha outro.
        </p>
      )}
      {comPerfil.length === 0 && (
        <p className="login-error" role="alert">
          Nenhum usuário com perfil do Eventos no banco {teste ? "de teste" : "local"}. Rode <code>{comandoDoBanco}</code> de novo.
        </p>
      )}
      <div className="login-apps">
        {comPerfil.map((usuario) => (
          <OpcaoDeUsuario key={usuario.usuarioId} usuario={usuario} atual={usuario.usuarioId === atualId} />
        ))}
      </div>
      {daSdc.length > 0 && (
        <>
          <p className="login-lead mt-4">SDC (agência de fora): só vê a área de voos e hospedagem dela.</p>
          <div className="login-apps">
            {daSdc.map((sdc) => (
              <form key={sdc.id} action={entrarComo}>
                <input type="hidden" name="usuarioId" value={sdc.id} />
                <button type="submit" className="login-app" aria-current={sdc.id === atualId ? "true" : undefined}>
                  <strong>{sdc.nome}</strong>
                  <small>{sdc.email} · SDC</small>
                  <span className="login-app-cta">{sdc.id === atualId ? "Você está como esta pessoa · entrar de novo" : "Entrar como SDC"}</span>
                </button>
              </form>
            ))}
          </div>
        </>
      )}
      {semPerfil.length > 0 && (
        <details className="mt-4 text-left" open={teste}>
          <summary className="cursor-pointer text-[13px] text-white/60">
            Staff e sem acesso ({semPerfil.length}) · quem é staff cai no “Meu cadastro”; quem não é, na tela Sem acesso
          </summary>
          <div className="login-apps mt-2">
            {semPerfil.map((usuario) => (
              <OpcaoDeUsuario key={usuario.usuarioId} usuario={usuario} atual={false} />
            ))}
          </div>
        </details>
      )}
      <p className="login-terms">
        {teste
          ? "Mesmos perfis e regras do login real. Só aparece no ambiente de teste, com o banco marcado como teste."
          : "Mesmos perfis e regras do login real. Só aparece com as três travas do banco local abertas."}
      </p>
    </MolduraDeEntrada>
  );
}
