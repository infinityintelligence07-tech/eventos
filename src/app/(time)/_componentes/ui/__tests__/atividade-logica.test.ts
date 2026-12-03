import { describe, expect, it, vi } from "vitest";

import { criarRegistroDeAtividade, levaAOutraTela, LIMITE_DA_NAVEGACAO_MS } from "../atividade-logica";

function registroComRelogio() {
  const marcados: { ms: number; fazer: () => void; cancelado: boolean }[] = [];
  const registro = criarRegistroDeAtividade({
    depois: (ms, fazer) => {
      const marcado = { ms, fazer, cancelado: false };
      marcados.push(marcado);
      return marcado;
    },
    cancelar: (marcado) => {
      (marcado as { cancelado: boolean }).cancelado = true;
    },
  });
  return { registro, marcados };
}

describe("registro de atividade", () => {
  it("mostra a atividade enquanto houver trabalho em curso, e gravar vence carregar", () => {
    const { registro } = registroComRelogio();
    expect(registro.atual()).toBeNull();
    const fimDaTela = registro.iniciar("carregando");
    expect(registro.atual()).toBe("carregando");
    const fimDaAcao = registro.iniciar("salvando");
    expect(registro.atual()).toBe("salvando");
    fimDaAcao();
    expect(registro.atual()).toBe("carregando");
    fimDaTela();
    expect(registro.atual()).toBeNull();
  });

  it("duas ações ao mesmo tempo: só some quando as duas terminam, e encerrar duas vezes não desconta duas", () => {
    const { registro } = registroComRelogio();
    const primeira = registro.iniciar("salvando");
    const segunda = registro.iniciar("salvando");
    primeira();
    primeira();
    expect(registro.atual()).toBe("salvando");
    segunda();
    expect(registro.atual()).toBeNull();
  });

  it("avisa quem assina só quando o que aparece muda", () => {
    const { registro } = registroComRelogio();
    const ouvinte = vi.fn();
    const sair = registro.assinar(ouvinte);
    const primeira = registro.iniciar("salvando");
    const segunda = registro.iniciar("salvando");
    expect(ouvinte).toHaveBeenCalledTimes(1);
    primeira();
    segunda();
    expect(ouvinte).toHaveBeenCalledTimes(2);
    sair();
    registro.iniciar("carregando");
    expect(ouvinte).toHaveBeenCalledTimes(2);
  });

  it("uma navegação por vez: a nova substitui a anterior e a chegada da tela encerra", () => {
    const { registro, marcados } = registroComRelogio();
    registro.navegacaoIniciada();
    registro.navegacaoIniciada();
    expect(marcados[0]!.cancelado).toBe(true);
    expect(registro.atual()).toBe("carregando");
    registro.navegacaoConcluida();
    expect(registro.atual()).toBeNull();
    expect(marcados[1]!.cancelado).toBe(true);
    // Chegada sem navegação em curso (primeira tela, voltar do navegador) não faz nada.
    registro.navegacaoConcluida();
    expect(registro.atual()).toBeNull();
  });

  it("navegação que nunca troca o endereço não deixa o indicador preso", () => {
    const { registro, marcados } = registroComRelogio();
    registro.navegacaoIniciada();
    expect(marcados[0]!.ms).toBe(LIMITE_DA_NAVEGACAO_MS);
    marcados[0]!.fazer();
    expect(registro.atual()).toBeNull();
  });
});

describe("clique em link", () => {
  const aqui = "https://eventos.exemplo.test/eventos/1/escala?etapa=escala";
  const clique = (destino: string, resto: Partial<Parameters<typeof levaAOutraTela>[0]> = {}) => levaAOutraTela({ destino, aqui, ...resto });

  it("outra tela ou outros parâmetros do mesmo app: carrega", () => {
    expect(clique("https://eventos.exemplo.test/escalas")).toBe(true);
    expect(clique("https://eventos.exemplo.test/eventos/1/escala?etapa=escala&vaga=9")).toBe(true);
  });

  it("mesmo endereço ou só a âncora: nada é pedido", () => {
    expect(clique(aqui)).toBe(false);
    expect(clique(`${aqui}#conteudo`)).toBe(false);
  });

  it("outra aba, download, outro site, arquivo e saída do app não mostram o indicador", () => {
    expect(clique("https://eventos.exemplo.test/escalas", { target: "_blank" })).toBe(false);
    expect(clique("https://eventos.exemplo.test/escalas", { comTecla: true })).toBe(false);
    expect(clique("https://eventos.exemplo.test/escalas", { botao: 1 })).toBe(false);
    expect(clique("https://eventos.exemplo.test/escalas", { download: true })).toBe(false);
    expect(clique("https://wa.me/5511999999999")).toBe(false);
    expect(clique("https://eventos.exemplo.test/api/comprovantes/1")).toBe(false);
    expect(clique("https://eventos.exemplo.test/auth/encerrar")).toBe(false);
    expect(clique("mailto:alguem@exemplo.test")).toBe(false);
    expect(clique("não é endereço")).toBe(false);
  });
});
