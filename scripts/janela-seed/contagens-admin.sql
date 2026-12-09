-- Contagens só de leitura, copiadas do RETURN QUERY de eventos.seed_precheck()
-- na 0030 v6 (head 7670808797243fb3e53e17e06ffbce833647dc41).
-- Roda como o papel da URL admin, que no Supabase não é superuser.
-- Não chama a função: ela erra fechada sem o arquivo do GH.
BEGIN READ ONLY;
SELECT
  ((SELECT count(*) FROM sensivel.pessoa_dado_sensivel) + (SELECT count(*) FROM sensivel.pessoa_dados_bancarios) + (SELECT count(*) FROM sensivel.pessoa_documento))::integer::text
  || '|' ||
  (SELECT count(*) FROM eventos.mensagem m WHERE m.status = 'ENVIADA'
      AND NOT EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'mensagem' AND s.pk = m.id AND s.removido_em IS NULL))::integer::text
  || '|' ||
  (SELECT count(*) FROM eventos.registro_acao r WHERE r.origem = 'USUARIO' AND r.acao NOT LIKE 'SEED\_DEMO%' AND r.criado_em > pg_catalog.now() - interval '30 days')::integer::text
  || '|' ||
  (SELECT count(*) FROM eventos.pessoa_evento pe WHERE pe.iam_control_user_id IS NOT NULL)::integer::text
  || '|' ||
  (SELECT count(*) FROM core.pessoa p WHERE p.deleted_at IS NULL)::integer::text
  || '|' ||
  (SELECT count(*) FROM core.notificacao n WHERE n.convocacao_id IN (SELECT s.pk FROM eventos.seed_item s WHERE s.tabela = 'convocacao' AND s.removido_em IS NULL))::integer::text;
ROLLBACK;
