# Árvore de Natal Interativa 3D — GitHub Pages + Supabase

Árvore de Natal 3D (Three.js) com 40 bolinhas personalizáveis com foto/vídeo
e 12 caixas de presente de Amigo Secreto, sincronizadas em tempo real pelo
Supabase. Este pacote está pronto para enviar ao GitHub — nenhuma
funcionalidade ou parte do design foi removida ou simplificada.

## Arquivos

```text
arvore-natal/
├── index.html            # página principal (não renomeie: o GitHub Pages exige este nome)
├── style.css             # visual verde-escuro / dourado / vermelho (original)
├── script.js             # cena 3D + integração Supabase
├── supabase_setup.sql    # tabelas, bucket, RLS e funções RPC
├── .nojekyll             # impede o Jekyll do GitHub Pages de ignorar arquivos
├── README.md             # este guia
└── imagens/
    └── enfeites/         # pasta reservada (.gitkeep) — ver observação abaixo
```

> **Sobre `imagens/enfeites/`:** o código original não usa imagens locais —
> as fotos e vídeos das bolinhas são enviados para o bucket `enfeites` do
> Supabase Storage e voltam como URL pública. A pasta foi mantida na
> estrutura pedida, com um `.gitkeep` para o GitHub guardar a pasta vazia.
> Se quiser colocar uma imagem local no futuro, ela precisa ser referenciada
> no código; hoje nada aponta para essa pasta.

## Passo 1 — Subir no GitHub

1. No GitHub, crie um repositório chamado **`arvore-natal`** (público).
2. Envie **todos** os arquivos desta pasta para a branch `main`
   (botão *Add file → Upload files*, ou `git push`).
3. Vá em **Settings → Pages**:
   - *Build and deployment → Source:* **Deploy from a branch**
   - *Branch:* **main** e pasta **/(root)** → **Save**.
4. Aguarde 1 a 2 minutos. O endereço do site será:

   **`https://SEU-USUARIO.github.io/arvore-natal/`**

   (troque `SEU-USUARIO` pelo seu nome de usuário do GitHub.)

## Passo 2 — Criar o projeto no Supabase

1. Em [supabase.com](https://supabase.com), crie um projeto (o plano gratuito
   atende este projeto).
2. No menu lateral, abra **SQL Editor → New query**.
3. Cole **todo** o conteúdo de `supabase_setup.sql` e clique em **Run**.
4. Confira no SQL Editor:
   - `SELECT count(*) FROM public.bolinhas;` → **40**
   - `SELECT count(*) FROM public.presentes;` → **12**
   - Em **Storage**, o bucket **`enfeites`** deve existir e estar público.

O SQL cria: bucket `enfeites` (15 MB, JPG/PNG/WEBP/MP4/WEBM), tabelas
`bolinhas` (40) e `presentes` (12), RLS, as 5 funções RPC
(`salvar_bolinha`, `excluir_bolinha`, `salvar_presente`, `ler_presente`,
`excluir_presente`) e o Realtime das duas tabelas.

## Passo 3 — Ligar o site ao Supabase (2 valores)

1. No Supabase, vá em **Settings → API**.
2. Copie a **Project URL** e a chave **anon public**.
3. Abra o `script.js` e cole os dois valores no início do arquivo:

```js
const SUPABASE_URL = 'https://SEU-PROJETO.supabase.co';
const SUPABASE_ANON_KEY = 'SUA-CHAVE-ANON-PUBLICA';
```

4. Suba o `script.js` atualizado no GitHub e aguarde 1 a 2 minutos.

> **Nunca** cole a chave `service_role` (secreta) no `script.js`: o arquivo
> fica público no GitHub Pages e ela ignoraria toda a proteção. Use
> somente a chave **anon public**. As senhas das bolinhas e caixas são
> guardadas como hash (bcrypt) e a mensagem do amigo secreto só é revelada
> pela função `ler_presente`, com a senha certa — nem um `SELECT` direto
> consegue ler esses dados.

## Como testar

- **Computador e celular:** abra o link do GitHub Pages, arraste para girar
  360°, use pinça/scroll para zoom, clique numa bolinha e num presente.
- **Bolinha:** decore com foto ou vídeo (máx. 15 MB), crie a senha, feche e
  clique de novo para ver a foto na bolinha e no visualizador.
- **Presente:** guarde uma mensagem com senha, depois use **Ver Amigo
  Secreto → Abrir com Senha** e o botão de WhatsApp.
- **Tempo real:** abra o site em duas abas (ou dois celulares), decore uma
  bolinha numa delas — a outra atualiza sozinha, sem recarregar.
- **Contadores:** o rodapé mostra `X/40 Bolinhas` e `X/12 Presentes`.

## Se algo não funcionar

| Sintoma | O que conferir |
|---|---|
| No topo aparece `⚠ Configure SUPABASE_URL no script.js` | Os dois valores do Passo 3 ainda estão como `SEU-PROJETO` / `SUA-CHAVE-ANON-PUBLICA`. |
| `● Modo Offline` ou `● Erro ao carregar dados` | SQL não rodou (ou rodou com erro), URL/chave erradas, ou projeto Supabase pausado. Rode o SQL de novo — ele é idempotente. |
| Salvou, mas a outra aba não atualiza | O Realtime depende da publicação criada no SQL (passo 7 do arquivo). Rode o `supabase_setup.sql` atualizado. |
| Upload falha | Arquivo maior que 15 MB ou fora de JPG/PNG/WEBP/MP4/WEBM; ou o bucket `enfeites` não foi criado. |
| Página em branco / árvore não aparece | Conexão com a internet (Three.js vem do CDN `unpkg.com` e as fontes do Google). Teste em outro navegador. |
| `404` no GitHub Pages | O arquivo precisa se chamar `index.html` na raiz do repositório, branch `main`, e o Pages precisa estar em *Deploy from a branch*. |

## O que foi ajustado (só o necessário)

Nada de design ou funcionalidade foi alterado. Ajustes técnicos:

1. **Nomes de arquivo:** o CSS enviado se chamava `style-352441f8.css`,
   mas o `index.html` procura `style.css` — renomeado. O HTML enviado se
   chamava `index-7bd7dc74.html` — renomeado para `index.html`, nome que o
   GitHub Pages exige na raiz.
2. **Caminhos:** já eram relativos (`style.css`, `script.js`), que é o
   correto para o GitHub Pages em subpasta (`usuario.github.io/arvore-natal/`).
   Adicionado `.nojekyll` e `theme-color` no celular.
3. **Realtime — erro de DELETE:** ao excluir uma bolinha ou caixa, o
   `payload.new` vem `null` e o código original quebrava o canal em tempo
   real. Agora o evento `DELETE` usa `payload.old.id`, limpa a bolinha/caixa
   na tela e atualiza os contadores.
4. **RPCs — `data` nulo:** se uma chamada falhasse, `data.ok` lançava
   `TypeError`. Trocado por `data?.ok` nas 5 chamadas.
5. **Carga inicial:** erro ao carregar `bolinhas`/`presentes` agora mostra
   `● Erro ao carregar dados` no topo, em vez de ficar `0/40` em silêncio.
6. **SQL — vazamento de dados sensíveis (importante):** a política `SELECT`
   original deixava qualquer pessoa com a chave anon ler `mensagem` e
   `senha_hash` com um `SELECT *`. O SQL agora limita o SELECT do anon às
   colunas seguras; senha e mensagem só existem dentro das RPCs.
7. **SQL — idempotente:** políticas agora usam `DROP POLICY IF EXISTS`
   antes de criar, então rodar o script duas vezes não dá erro.
8. **SQL — Realtime:** adicionada a inclusão das tabelas na publicação
   `supabase_realtime` (sem isso, a sincronização ao vivo não funciona).
9. **SQL — RPCs:** adicionado `SET search_path = public` nas funções
   `SECURITY DEFINER` e retorno de erro quando o id não existe.
