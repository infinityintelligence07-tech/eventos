# Regras do verificar-actions-fixadas.sh. Entrada: o YAML já convertido para JSON (um array com os documentos).
# Saída: uma linha "<aceitar|recusar>\t<valor de uses>" para cada chave `uses` encontrada em qualquer nível.
# A chave é comparada sem diferenciar maiúsculas (por precaução: o GitHub talvez ignore `Uses`, e recusar é o lado seguro).
# Aceita: ação local (./...), docker://imagem@sha256:<64 hex> e dono/repo[/caminho]@<40 hex>.
# Recusa: qualquer outro valor, inclusive valor que não seja texto (nulo, número, mapa, lista).
def usos:
  if type == "object" then
    ( to_entries[]
      | ( if (.key | ascii_downcase) == "uses" then
            {uso: (if (.value | type) == "string" then .value else null end)}
          else empty end ),
        (.value | usos) )
  elif type == "array" then (.[] | usos)
  else empty
  end;

def classificar:
  . as $u
  | if $u == null then "recusar"
    elif ($u | startswith("./")) then "aceitar"
    elif ($u | test("^docker://[^@[:space:]]+@sha256:[0-9a-f]{64}$")) then "aceitar"
    elif ($u | test("^[^@[:space:]]+@[0-9a-fA-F]{40}$")) then "aceitar"
    else "recusar" end;

usos | .uso as $u | "\($u | classificar)\t\($u)"
