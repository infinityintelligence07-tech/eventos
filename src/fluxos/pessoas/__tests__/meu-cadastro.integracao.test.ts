import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/core/db/database";
import { ConflitoDeVersaoError, RegraDeNegocioError } from "@/fluxos/_base";
import { abrirEnquete, carregarEnquete } from "@/fluxos/disponibilidade";
import { lerMeuNascimentoEFoto, meuCadastroSchema, nascimentoEFotoDoStaff } from "@/modules/pessoas";
import { COMANDO_DA_FUNCAO, COMANDO_DO_USUARIO } from "@/modules/pessoas/repository/nascimento-e-foto-repository";
import { type BancoDeTeste, type IntervaloDeConsulta, criarBancoDeTeste, desfazerFuncoesDa0021, TEST_DATABASE_URL } from "@/test/banco";

import { carregarPessoa } from "../consultas";
import { carregarMeuCadastro, salvarMeuCadastro, type StaffDaSessao, staffDaIdentidade } from "../meu-cadastro";

const banco = vi.hoisted(() => ({ escrita: null as Db | null, leitura: null as Db | null }));
// Mapas (Nominatim e BrasilAPI) controlados pelo teste: coordenada, nulo (não achou) ou "ERRO" (fora do ar).
type Resposta = { lat: number; lng: number } | null | "ERRO";
const mapa = vi.hoisted(() => ({ endereco: null as Resposta, cep: null as Resposta, pedidos: [] as string[] }));

vi.mock("@/fluxos/_base", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    bancoParaLeitura: async () => banco.leitura!,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(banco.escrita!, trabalho as never),
  };
});
vi.mock("@/core/integrations/localizacao/localizacao", () => {
  const responder = (resposta: Resposta) => {
    if (resposta === "ERRO") throw new Error("fora do ar");
    return resposta;
  };
  return {
    localizarEndereco: async (endereco: { rua: string; numero: string }) => {
      mapa.pedidos.push(`endereco:${endereco.numero} ${endereco.rua}`);
      return responder(mapa.endereco);
    },
    localizarCep: async (cep: string) => {
      mapa.pedidos.push(`cep:${cep}`);
      return responder(mapa.cep);
    },
  };
});

describe.skipIf(!TEST_DATABASE_URL)("Meu cadastro no banco", () => {
  let teste: BancoDeTeste;
  let leitura: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let staff: StaffDaSessao;
  let funcoes: Record<string, string>;
  const agora = new Date("2026-11-10T12:00:00Z");
  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const formulario = (mudanca: Record<string, unknown> = {}) =>
    meuCadastroSchema.parse({
      poloCodigo: "CPS",
      sexo: "F",
      camisetaModelo: "BABY_LOOK",
      camisetaTamanho: "M",
      funcoes: [funcoes.DJ],
      cep: "13015001",
      logradouro: "Rua Barão de Jaguara",
      numero: "100",
      cidade: "Campinas",
      uf: "SP",
      temCarro: "SIM",
      lugares: "3",
      consumoKmL: "11,5",
      ...mudanca,
    });
  const salvar = (mudanca: Record<string, unknown> = {}) =>
    salvarMeuCadastro(formulario(mudanca), staff, { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" }, agora);

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    // As funções de exemplo destes testes (Pai / mãe, Trainee de líder...) saíram na 0021: voltam só aqui.
    await desfazerFuncoesDa0021(teste);
    leitura = teste.dbComoPapel("app_eventos_leitura", 10);
    banco.escrita = teste.db;
    banco.leitura = leitura.db;
    await teste.sql(`insert into core.polo (codigo, nome) values ('CPS', 'Campinas'), ('POA', 'Porto Alegre')`);
    const { id: usuarioId } = (await um(`insert into core.usuario (email) values ('ana@exemplo.test') returning id`)) as { id: string };
    const { id: pessoaId } = (await um(`insert into core.pessoa (usuario_id, nome_completo, email) values ($1, 'Ana Souza', 'ana@exemplo.test') returning id`, [usuarioId])) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, possui_camiseta, fez_confronto, tem_cnpj) values ($1, true, true, false)`, [pessoaId]);
    funcoes = Object.fromEntries(((await teste.sql(`select codigo, id from eventos.funcao`)) as { codigo: string; id: string }[]).map((linha) => [linha.codigo, linha.id]));
    // O time já habilitou STAFF.
    await teste.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id, nivel) values ($1, $2, 'HABILITADO')`, [pessoaId, funcoes.STAFF]);
    await teste.sql(`insert into core.usuario (email) values ('sem-staff@exemplo.test')`);
  }, 60_000);

  afterAll(async () => {
    await leitura?.encerrar();
    await teste?.encerrar();
  }, 60_000);

  it("a sessão vira o staff pelo e-mail (sem diferenciar maiúsculas); quem não é staff fica de fora", async () => {
    staff = (await staffDaIdentidade({ email: "ANA@exemplo.test" }))!;
    expect(staff).toMatchObject({ nome: "Ana Souza", email: "ana@exemplo.test" });
    expect(await staffDaIdentidade({ usuarioId: staff.usuarioId })).toEqual(staff);
    expect(await staffDaIdentidade({ email: "sem-staff@exemplo.test" })).toBeNull();
    const carregado = (await carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId))!;
    expect(carregado.pendencias).toEqual(expect.arrayContaining(["SEXO", "CAMISETA", "LOCALIZACAO"]));
    expect(carregado.ficha).toMatchObject({ nomeCompleto: "Ana Souza", nomeSocial: null, email: "ana@exemplo.test", telefone: null });
    expect(carregado.ficha.perfil).toMatchObject({ possuiCamiseta: true, fezConfronto: true, temCnpj: false });
    // Mesma consulta com o papel da produção (grants por coluna e RLS em core): o staff se acha.
    const comoLeitura = await teste.comoPapel(
      "app_eventos_leitura",
      `select p.id from core.usuario u join core.pessoa p on p.usuario_id = u.id and p.deleted_at is null
         join eventos.pessoa_evento pe on pe.pessoa_id = p.id
        where u.ativo and u.deleted_at is null and lower(u.email) = 'ana@exemplo.test'`,
    );
    expect(comoLeitura).toEqual([{ id: staff.pessoaId }]);
  });

  it("salva tudo numa vez; a coordenada vem do endereço; rua e número não ficam no banco nem no histórico", async () => {
    mapa.endereco = { lat: -22.905, lng: -47.061 };
    await expect(salvar()).resolves.toEqual({ localizacao: "CALCULADA" });
    expect(mapa.pedidos).toEqual(["endereco:100 Rua Barão de Jaguara"]);

    const gravado = await um(
      `select pe.sexo, pe.camiseta_modelo, pe.camiseta_tamanho, pe.possui_camiseta, pe.fez_confronto, pe.tem_cnpj, pe.cep, pe.cidade, pe.uf, pe.lat, pe.lng,
              pe.geocodificado_em is not null as geocodificado, pe.cadastro_revisado_em is not null as revisado, po.codigo as polo,
              v.lugares, v.consumo_km_l::text as consumo
         from eventos.pessoa_evento pe left join core.polo po on po.id = pe.polo_id left join eventos.pessoa_veiculo v on v.pessoa_id = pe.pessoa_id
        where pe.pessoa_id = $1`,
      [staff.pessoaId],
    );
    expect(gravado).toEqual({
      sexo: "F", camiseta_modelo: "BABY_LOOK", camiseta_tamanho: "M", possui_camiseta: true, fez_confronto: true, tem_cnpj: false, cep: "13015001", cidade: "Campinas", uf: "SP",
      lat: -22.905, lng: -47.061, geocodificado: true, revisado: true, polo: "CPS", lugares: 3, consumo: "11.5",
    });
    const funcoesGravadas = await teste.sql(
      `select f.codigo, pf.nivel from eventos.pessoa_funcao pf join eventos.funcao f on f.id = pf.funcao_id where pf.pessoa_id = $1 order by f.codigo`,
      [staff.pessoaId],
    );
    expect(funcoesGravadas).toEqual([{ codigo: "DJ", nivel: "TRAINEE" }, { codigo: "STAFF", nivel: "HABILITADO" }]);

    const registro = await um(`select acao, usuario_id, dados::text as dados from eventos.registro_acao where entidade_id = $1 order by criado_em desc limit 1`, [staff.pessoaId]);
    expect(registro).toMatchObject({ acao: "CADASTRO_REVISADO", usuario_id: staff.usuarioId });
    for (const valorPessoal of ["Barão", "13015001", "Campinas", "-22.9", "BABY_LOOK", "CPS"]) expect(registro.dados).not.toContain(valorPessoal);
    expect(JSON.parse(registro.dados as string).campos).toEqual(expect.arrayContaining(["sexo", "funcoes", "poloId", "localizacao"]));
  });

  it("sem rua e número mantém a coordenada; endereço não achado cai no CEP (aproximada); mapas fora do ar não impedem salvar", async () => {
    mapa.pedidos = [];
    await expect(salvar({ logradouro: "", numero: "", temCarro: "NAO" })).resolves.toEqual({ localizacao: "MANTIDA" });
    expect(mapa.pedidos).toEqual([]);
    expect(await um(`select lat, (select count(*)::int from eventos.pessoa_veiculo where pessoa_id = $1) as carros from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).toEqual({ lat: -22.905, carros: 0 });

    mapa.endereco = null;
    mapa.cep = { lat: -22.9056, lng: -47.0608 };
    await expect(salvar({ numero: "200" })).resolves.toEqual({ localizacao: "APROXIMADA" });
    expect(mapa.pedidos).toEqual(["endereco:200 Rua Barão de Jaguara", "cep:13015001"]);
    expect((await um(`select lat from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).lat).toBe(-22.9056);

    mapa.endereco = "ERRO";
    mapa.cep = "ERRO";
    await expect(salvar({ numero: "300", sexo: "M" })).resolves.toEqual({ localizacao: "INDISPONIVEL" });
    expect(await um(`select lat, sexo from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).toEqual({ lat: -22.9056, sexo: "M" });

    mapa.endereco = null;
    mapa.cep = null;
    await expect(salvar({ numero: "400" })).resolves.toEqual({ localizacao: "NAO_ENCONTRADA" });
  });

  it("quem ainda não tem localização e só põe o CEP recebe o ponto do CEP", async () => {
    await teste.sql(`update eventos.pessoa_evento set lat = null, lng = null where pessoa_id = $1`, [staff.pessoaId]);
    mapa.pedidos = [];
    mapa.cep = { lat: -22.9056, lng: -47.0608 };
    await expect(salvar({ logradouro: "", numero: "" })).resolves.toEqual({ localizacao: "APROXIMADA" });
    expect(mapa.pedidos).toEqual(["cep:13015001"]);
    await teste.sql(`update eventos.pessoa_evento set lat = null, lng = null where pessoa_id = $1`, [staff.pessoaId]);
    await expect(salvar({ logradouro: "", numero: "", cep: "" })).resolves.toEqual({ localizacao: "SEM_ENDERECO" });
  });

  it("desmarcar tira só a sugestão (TRAINEE); a habilitada pelo time fica; polo inexistente é recusado", async () => {
    await salvar({ funcoes: [] });
    expect(await teste.sql(`select f.codigo from eventos.pessoa_funcao pf join eventos.funcao f on f.id = pf.funcao_id where pf.pessoa_id = $1`, [staff.pessoaId])).toEqual([{ codigo: "STAFF" }]);
    await expect(salvar({ poloCodigo: "XYZ" })).rejects.toBeInstanceOf(RegraDeNegocioError);
  });

  it("Pai / mãe não aparece nas funções do Meu cadastro nem pode ser escolhida", async () => {
    const carregado = (await carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId))!;
    expect(carregado.opcoes.funcoes.map((funcao) => funcao.codigo)).not.toContain("PAI_MAE");
    expect(carregado.opcoes.funcoes.map((funcao) => funcao.codigo)).toContain("TRAINEE_LIDER");
    await expect(salvar({ funcoes: [funcoes.PAI_MAE] })).rejects.toBeInstanceOf(RegraDeNegocioError);
    expect(await teste.sql(`select f.codigo from eventos.pessoa_funcao pf join eventos.funcao f on f.id = pf.funcao_id where pf.pessoa_id = $1`, [staff.pessoaId])).toEqual([{ codigo: "STAFF" }]);
  });

  it("grava o tamanho G1 e a ficha volta com ele selecionável", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    mapa.endereco = { lat: -22.905, lng: -47.061 };
    await salvar({ camisetaTamanho: "G1" });
    expect((await um(`select camiseta_tamanho from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).camiseta_tamanho).toBe("G1");
    expect((await carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId))?.ficha.perfil.camisetaTamanho).toBe("G1");
  });

  it("trocar o polo e salvar faz a enquete usar o polo novo, não o do vínculo", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    const { id: poloCps } = (await um(`select id from core.polo where codigo = 'CPS'`)) as { id: string };
    await teste.sql(`delete from core.vinculo where pessoa_id = $1`, [staff.pessoaId]);
    await teste.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2025-01-01', 'ATIVO')`, [staff.pessoaId, poloCps]);
    await teste.sql(`update eventos.pessoa_evento set polo_id = null where pessoa_id = $1`, [staff.pessoaId]);

    const { id: eventoId } = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status) values ('Confronto polo', 'CONF_POLO', '2026-11-20T03:00:00Z', '2026-11-21T03:00:00Z', 'PLANEJADO') returning id`,
    )) as { id: string };
    const enqueteId = await abrirEnquete(
      { titulo: "Polo", fechaEm: new Date("2026-11-18T02:59:00Z"), eventoIds: [eventoId] },
      { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" },
      agora,
    );
    const poloNaEnquete = async () => {
      const enquete = await carregarEnquete(enqueteId, {}, agora);
      return enquete?.linhas.find((linha) => linha.pessoa.pessoaId === staff.pessoaId)?.pessoa.poloCodigo ?? null;
    };

    expect(await poloNaEnquete()).toBe("CPS");
    mapa.endereco = { lat: -30.03, lng: -51.23 };
    await salvar({ poloCodigo: "POA" });
    expect(await poloNaEnquete()).toBe("POA");
    expect((await um(`select po.codigo from eventos.pessoa_evento pe join core.polo po on po.id = pe.polo_id where pe.pessoa_id = $1`, [staff.pessoaId])).codigo).toBe("POA");
  });

  it("não carrega o último evento; a ficha da pessoa, que usa a função, continua carregando", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    const { id: eventoId } = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status) values ('Último', 'ULTIMO_MEU', '2026-10-01T03:00:00Z', '2026-10-02T03:00:00Z', 'PLANEJADO') returning id`,
    )) as { id: string };
    const { id: escalaId } = (await um(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status) values ($1, '2026-10-01', '08:00', '18:00', 1, 'ABERTA') returning id`,
      [eventoId],
    )) as { id: string };
    await teste.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status) values ($1, $2, 'ACEITA')`, [escalaId, staff.pessoaId]);

    expect((await carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId))?.ficha.ultimoEvento).toBeNull();
    expect((await carregarPessoa(staff.pessoaId, agora))?.ultimoEvento).toMatchObject({ codigo: "ULTIMO_MEU" });
  });

  const carregar = () => carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId);

  it("mostra a data completa da própria pessoa; foto fora da allowlist não é exibida", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.sql(`update core.pessoa set data_nascimento = '1990-03-15', foto = 'https://fotos.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    const carregado = (await carregar())!;
    expect(carregado.nascimentoEFoto).toEqual({ situacao: "LIDO", dataNascimento: "15/03/1990", dataNascimentoIso: "1990-03-15", foto: null });

    await teste.sql(`update core.pessoa set foto = 'http://fotos.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    expect((await carregar())!.nascimentoEFoto).toMatchObject({ situacao: "LIDO", dataNascimento: "15/03/1990", foto: null });
    await teste.sql(`update core.pessoa set foto = 'https://outro.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    expect((await carregar())!.nascimentoEFoto).toMatchObject({ situacao: "LIDO", foto: null });
  });

  it("função ausente ou 0 linhas vira indisponível e o resto da ficha continua", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.removerFuncaoDeNascimento();
    try {
      const carregado = (await carregar())!;
      expect(carregado.nascimentoEFoto).toEqual({ situacao: "INDISPONIVEL" });
      expect(carregado.ficha.nomeCompleto).toBe("Ana Souza");
    } finally {
      await teste.reaplicarNascimentoEFoto();
    }

    await teste.sql(`update core.usuario set ativo = false where id = $1`, [staff.usuarioId]);
    try {
      expect((await carregar())!.nascimentoEFoto.situacao).toBe("INDISPONIVEL");
    } finally {
      await teste.sql(`update core.usuario set ativo = true where id = $1`, [staff.usuarioId]);
    }
  });

  it("o staff A não vê nascimento nem foto de B: a identidade é a da sessão", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.sql(`update core.pessoa set data_nascimento = '1990-03-15', foto = 'https://fotos.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    const { id: usuarioB } = (await um(`insert into core.usuario (email) values ('bruno-nascimento@exemplo.test') returning id`)) as { id: string };
    const { id: pessoaB } = (await um(
      `insert into core.pessoa (usuario_id, nome_completo, email, data_nascimento, foto) values ($1, 'Bruno Lima', 'bruno-nascimento@exemplo.test', '1988-01-02', 'https://fotos.exemplo.test/bruno.jpg') returning id`,
      [usuarioB],
    )) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoaB]);
    const bruno = (await staffDaIdentidade({ email: "bruno-nascimento@exemplo.test" }))!;

    const daAna = (await carregarMeuCadastro(staff.pessoaId, agora, staff.usuarioId))!.nascimentoEFoto;
    const doBruno = (await carregarMeuCadastro(bruno.pessoaId, agora, bruno.usuarioId))!.nascimentoEFoto;
    expect(daAna.situacao === "LIDO" && daAna.dataNascimento).toBe("15/03/1990");
    expect(doBruno.situacao === "LIDO" && doBruno.dataNascimento).toBe("02/01/1988");
    expect(daAna.situacao === "LIDO" && daAna.dataNascimento).not.toBe("02/01/1988");
  });

  it("depois do COMMIT a mesma conexão, sem o setting, recebe 0 linhas", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.sql(`update core.pessoa set data_nascimento = '1990-03-15', foto = 'https://fotos.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    await teste.comConexao(async (cliente) => {
      await cliente.query("BEGIN");
      await cliente.query(COMANDO_DO_USUARIO, [staff.usuarioId]);
      const durante = await cliente.query(COMANDO_DA_FUNCAO);
      expect(durante.rows).toEqual([{ data_nascimento: "1990-03-15", foto: "https://fotos.exemplo.test/ana.jpg" }]);
      await cliente.query("COMMIT");
      expect((await cliente.query(COMANDO_DA_FUNCAO)).rows).toEqual([]);
    });

    await teste.comConexao(async (cliente) => {
      await cliente.query("BEGIN READ ONLY");
      await cliente.query("SET LOCAL ROLE app_eventos_leitura");
      await cliente.query(COMANDO_DO_USUARIO, [staff.usuarioId]);
      const linhas = await cliente.query(COMANDO_DA_FUNCAO);
      expect(linhas.rows[0]).toMatchObject({ data_nascimento: "1990-03-15" });
      await cliente.query("COMMIT");
      expect((await cliente.query(COMANDO_DA_FUNCAO)).rows).toEqual([]);
    });
  });

  it("app_eventos recebe indisponível, só o papel de leitura executa, e o setting não vaza no pool de uma conexão", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.sql(`update core.pessoa set data_nascimento = '1990-03-15', foto = 'https://fotos.exemplo.test/ana.jpg' where id = $1`, [staff.pessoaId]);
    const semGrant = teste.dbComoPapel("app_eventos");
    try {
      expect(await nascimentoEFotoDoStaff(() => lerMeuNascimentoEFoto(semGrant.db, staff.usuarioId), new Set())).toEqual({ situacao: "INDISPONIVEL" });
    } finally {
      await semGrant.encerrar();
    }

    const acl = await teste.aclDaFuncaoDeNascimento();
    expect(acl).toContain("app_eventos_leitura=X/");
    expect(acl).not.toMatch(/(^|\{|,)=X\//);
    expect(acl.split(",").some((item) => item.replace("{", "").startsWith("app_eventos="))).toBe(false);

    const unico = teste.dbComoPapel("app_eventos_leitura", 1);
    const cliente = await unico.pool.connect();
    try {
      await cliente.query("BEGIN");
      await cliente.query(COMANDO_DO_USUARIO, [staff.usuarioId]);
      expect((await cliente.query(COMANDO_DA_FUNCAO)).rows).toHaveLength(1);
      await cliente.query("COMMIT");
      await cliente.query("BEGIN");
      expect((await cliente.query(COMANDO_DA_FUNCAO)).rows).toEqual([]);
      await cliente.query("ROLLBACK");
    } finally {
      cliente.release();
      await unico.encerrar();
    }
  });

  it("a leitura nova entra na leva que já existe; o ramo da transação é medido com 115 ms", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    const rastro = leitura.instrumentar(115);
    const marca = rastro.intervalos.length;
    try {
      await carregar();
    } finally {
      rastro.parar();
    }
    const daTela = rastro.intervalos.slice(marca);
    const doRamo = daTela.filter((item) => new RegExp(["\\bbegin\\b", "\\bcommit\\b", "meu_" + "nascimento_e_foto", "set_" + "config"].join("|")).test(item.texto));
    const outros = daTela.filter((item) => !doRamo.includes(item));
    const inicioDoRamo = Math.min(...doRamo.map((item) => item.inicio));
    const fimDosOutros = Math.max(...outros.map((item) => item.fim));
    expect(doRamo.length).toBeGreaterThanOrEqual(4);
    expect(levasDe(doRamo)).toBeGreaterThanOrEqual(4);
    expect(inicioDoRamo).toBeLessThan(fimDosOutros);
    const msDoRamo = Math.max(...doRamo.map((item) => item.fim)) - Math.min(...doRamo.map((item) => item.inicio));
    const msDosOutros = Math.max(...outros.map((item) => item.fim)) - Math.min(...outros.map((item) => item.inicio));
    expect(msDoRamo).toBeGreaterThan(msDosOutros);
    // Medido com 115 ms por ida: o ramo da transação são 4 comandos em sequência (~465 ms) e passa o
    // caminho dos outros ramos (~233 ms, 2 idas). A contagem de levas da tela inteira oscila com o
    // relógio; o que fica travado é o ramo novo ser o mais longo, dentro do Promise.all.
    expect(levasDe(doRamo)).toBe(4);
    expect(Math.round(msDoRamo)).toBeGreaterThan(400);
    expect(Math.round(msDosOutros)).toBeLessThan(Math.round(msDoRamo));
  }, 20_000);

  it("salva só a camiseta e deixa o CNPJ do time intacto; antes velho desfaz a transação inteira", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    await teste.sql(`update eventos.pessoa_evento set possui_camiseta = false, fez_confronto = true, tem_cnpj = true, sexo = 'F' where pessoa_id = $1`, [staff.pessoaId]);
    mapa.endereco = { lat: -22.905, lng: -47.061 };
    await expect(salvar({ possuiCamiseta: { antes: false, depois: true } })).resolves.toMatchObject({ localizacao: "CALCULADA" });
    expect(await um(`select possui_camiseta, fez_confronto, tem_cnpj from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).toEqual({
      possui_camiseta: true,
      fez_confronto: true,
      tem_cnpj: true,
    });
    const registro = await um(`select dados::text as dados from eventos.registro_acao where entidade_id = $1 order by criado_em desc limit 1`, [staff.pessoaId]);
    const dados = JSON.parse(registro.dados as string) as { campos: string[]; pelaPropriaPessoa: boolean };
    expect(dados.pelaPropriaPessoa).toBe(true);
    expect(dados.campos).toContain("possuiCamiseta");
    expect(dados.campos).not.toContain("temCnpj");
    expect(registro.dados).not.toMatch(/antes|depois/);

    const congelado = await um(`select sexo, possui_camiseta, tem_cnpj, cadastro_revisado_em from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId]);
    const registros = await um(`select count(*)::int as n from eventos.registro_acao where entidade_id = $1`, [staff.pessoaId]);
    await expect(salvar({ sexo: "M", possuiCamiseta: { antes: false, depois: true } })).rejects.toBeInstanceOf(ConflitoDeVersaoError);
    expect(await um(`select sexo, possui_camiseta, tem_cnpj, cadastro_revisado_em from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).toEqual(congelado);
    expect(await um(`select count(*)::int as n from eventos.registro_acao where entidade_id = $1`, [staff.pessoaId])).toEqual(registros);
  });

  it("o staff só grava a própria pessoa", async () => {
    staff = (await staffDaIdentidade({ email: "ana@exemplo.test" }))!;
    const { id: outra } = (await um(
      `insert into core.pessoa (nome_completo, email) values ('Outra Pessoa', 'outra@exemplo.test') returning id`,
    )) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, possui_camiseta, fez_confronto, tem_cnpj) values ($1, false, false, false)`, [outra]);
    await teste.sql(`update eventos.pessoa_evento set possui_camiseta = true where pessoa_id = $1`, [staff.pessoaId]);
    mapa.endereco = { lat: -22.905, lng: -47.061 };
    await salvar({ possuiCamiseta: { antes: true, depois: false } });
    expect(await um(`select possui_camiseta from eventos.pessoa_evento where pessoa_id = $1`, [staff.pessoaId])).toEqual({ possui_camiseta: false });
    expect(await um(`select possui_camiseta, fez_confronto, tem_cnpj from eventos.pessoa_evento where pessoa_id = $1`, [outra])).toEqual({
      possui_camiseta: false,
      fez_confronto: false,
      tem_cnpj: false,
    });
  });
});

function levasDe(intervalos: IntervaloDeConsulta[]): number {
  const ordenados = [...intervalos].sort((a, b) => a.inicio - b.inicio || a.fim - b.fim);
  let levas = 0;
  let fimDaLeva = Number.NEGATIVE_INFINITY;
  for (const item of ordenados) {
    if (item.inicio >= fimDaLeva - 2) {
      levas += 1;
      fimDaLeva = item.fim;
    } else if (item.fim > fimDaLeva) {
      fimDaLeva = item.fim;
    }
  }
  return levas;
}
