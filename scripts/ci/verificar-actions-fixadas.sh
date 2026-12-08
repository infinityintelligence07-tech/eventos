#!/usr/bin/env bash
# Confere, lendo o YAML de verdade (yq + jq, sem regex sobre o texto), se toda chave `uses:` dos arquivos YAML de
# .github aponta para algo imutável. Substitui a versão que casava `uses:` por regex linha a linha e que deixava
# passar `uses` entre aspas, com espaço antes dos dois pontos, com o valor na linha seguinte, por alias, em maiúsculas
# ou em YAML quebrado.
#
# Aceita:
#   - ação local:                ./caminho
#   - imagem Docker por digest:  docker://imagem@sha256:<64 hex>
#   - ação remota:               dono/repo[/caminho]@<40 hex>  E comentário de versão na mesma linha (# v4, # v4.1.2)
# Recusa (exit 1, fail-closed):
#   - qualquer outro `uses` (tag, branch, SHA curto ou com sufixo, expressão ${{ }}, valor que não é texto);
#   - SHA sem comentário de versão (a bump do Dependabot depende dele para atualizar a ação);
#   - YAML ilegível, alias sem âncora, chave repetida no mesmo mapa, merge key (<<);
#   - faltar .github, yq (mikefarah v4) ou jq. O runner ubuntu-latest traz os dois instalados; não há dependência nova no projeto.
# Uso: bash scripts/ci/verificar-actions-fixadas.sh [raiz-do-repositório]
set -euo pipefail

raiz="${1:-.}"
if [ ! -d "$raiz/.github" ]; then
  echo "Não achei $raiz/.github" >&2
  exit 1
fi
for ferramenta in yq jq; do
  if ! command -v "$ferramenta" >/dev/null 2>&1; then
    echo "Falta a ferramenta '$ferramenta' (fail-closed)." >&2
    exit 1
  fi
done
# Há outro `yq` (kislyuk, em Python) com sintaxe diferente: só o do mikefarah, v4, serve.
if ! yq --version 2>&1 | grep -Eq 'mikefarah/yq.* version v?4\.'; then
  echo "O yq precisa ser o do mikefarah, versão 4 (achei: $(yq --version 2>&1 | head -n 1))." >&2
  exit 1
fi

aqui="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
regras="$aqui/usos-actions.jq"
if [ ! -f "$regras" ]; then
  echo "Não achei $regras" >&2
  exit 1
fi

# Uma linha por `uses` (em qualquer nível, chave sem diferenciar maiúsculas):
#   linha <TAB> tipo-do-nó (scalar|alias|map|seq) <TAB> "#"+comentário do fim da linha <TAB> "="+valor
# (os prefixos # e = evitam que o `read` junte campos vazios vizinhos, já que TAB conta como espaço para ele)
consulta_usos='.. | select(kind == "map") | to_entries | .[] | select((.key | downcase) == "uses") | .value | [line, kind, "#" + (line_comment // ""), "=" + to_string] | @tsv'
sha40='^[^@[:space:]]+@[0-9a-fA-F]{40}$'
# Comentário de versão: primeira palavra depois do # começa com número, com ou sem v (v4, v4.1.2, 4.1.2).
versao='^v?[0-9]+([.][0-9A-Za-z]+)*([-+][0-9A-Za-z.-]+)?$'

falhou=0
while IFS= read -r arquivo; do
  # 1) O YAML precisa ser legível.
  if ! json="$(yq eval-all -o=json '[.]' "$arquivo" 2>/dev/null)"; then
    echo "$arquivo: YAML ilegível (sintaxe inválida ou alias não resolvido). Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi

  # 2) Chave repetida no mesmo mapa: um parser fica com a primeira e outro com a última.
  repetidas="$(yq '[.. | select(kind == "map") | (keys | length) - (keys | unique | length)] | map(select(. > 0)) | length' "$arquivo" 2>/dev/null || echo erro)"
  if [ "$repetidas" != "0" ]; then
    echo "$arquivo: chave repetida no mesmo mapa (ou erro ao inspecionar). Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi

  # 3) Todo `uses` precisa estar fixado.
  if ! saida="$(printf '%s' "$json" | jq -r -f "$regras" 2>/dev/null)"; then
    echo "$arquivo: erro ao analisar o YAML convertido. Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi
  falhas_antes="$falhou"
  remotos_aceitos=0
  while IFS= read -r item; do
    [ -z "$item" ] && continue
    classe="${item%%$'\t'*}"
    uso="${item#*$'\t'}"
    if [ "$classe" = "recusar" ]; then
      echo "$arquivo: uses sem SHA de 40 hex: $uso" >&2
      falhou=$((falhou + 1))
    elif [[ "$uso" =~ $sha40 && "$uso" != ./* ]]; then
      remotos_aceitos=$((remotos_aceitos + 1))
    fi
  done <<< "$saida"

  # 4) Ação remota fixada por SHA precisa de comentário de versão na linha. O alias herda o da âncora.
  if ! tabela="$(yq "$consulta_usos" "$arquivo" 2>/dev/null)"; then
    echo "$arquivo: erro ao ler os comentários do YAML. Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
    continue
  fi
  remotos_conferidos=0
  aliases_vistos=0
  while IFS=$'\t' read -r numero tipo comentario valor; do
    [ -z "$numero" ] && continue
    comentario="${comentario#\#}"
    valor="${valor#=}"
    if [ "$tipo" = "alias" ]; then
      # O yq mostra o alias como *nome, não como o valor da âncora; o comentário que vale é o da âncora, conferido à parte.
      aliases_vistos=$((aliases_vistos + 1))
      continue
    fi
    if ! [[ "$valor" =~ $sha40 ]] || [[ "$valor" == ./* ]]; then
      continue
    fi
    if [ -z "$comentario" ]; then
      # Fluxo `{uses: x@sha } # v4`: o yq prende o comentário à lista, não ao valor. Olha no texto, depois do valor.
      linha_crua="$(sed -n "${numero}p" "$arquivo")"
      resto="${linha_crua#*"$valor"}"
      if [[ "$resto" =~ ^[^#]*[[:space:]]#[[:space:]]*(.*)$ ]]; then
        comentario="${BASH_REMATCH[1]}"
      fi
    fi
    comentario="${comentario#"${comentario%%[![:space:]#]*}"}"
    primeira="${comentario%%[[:space:]]*}"
    if [[ "$primeira" =~ $versao ]]; then
      remotos_conferidos=$((remotos_conferidos + 1))
    else
      echo "$arquivo:$numero: uses fixado por SHA sem comentário de versão (esperado '# v4' no fim da linha): $valor" >&2
      falhou=$((falhou + 1))
    fi
  done <<< "$tabela"
  # Se o yq e o jq não enxergaram as mesmas ações remotas (as repetidas por alias contam à parte), algo escapou
  # do conferidor de comentários: recusa.
  if [ "$falhou" -eq "$falhas_antes" ] && { [ "$remotos_aceitos" -lt "$remotos_conferidos" ] || [ "$remotos_aceitos" -gt $((remotos_conferidos + aliases_vistos)) ]; }; then
    echo "$arquivo: o conferidor de comentários viu $remotos_conferidos ação(ões) remota(s) (+ $aliases_vistos alias) e o de SHA viu $remotos_aceitos. Recusado (fail-closed)." >&2
    falhou=$((falhou + 1))
  fi
done < <(find "$raiz/.github" -type f \( -name '*.yml' -o -name '*.yaml' \) | sort)

if [ "$falhou" -ne 0 ]; then
  echo "Actions precisam estar fixadas por SHA de 40 caracteres com comentário de versão (ou docker:// por digest sha256). Actions locais (./) são a exceção." >&2
  exit 1
fi

echo "Actions fixadas por SHA."
