-- ============================================================================
-- ÁRVORE DE NATAL 3D — supabase_setup.sql
-- ----------------------------------------------------------------------------
-- COMO USAR: Supabase Dashboard -> SQL Editor -> New query -> cole este
-- arquivo inteiro -> Run. Pode rodar de novo sem erro: o script é
-- idempotente (DROP POLICY IF EXISTS / ON CONFLICT DO NOTHING).
--
-- O QUE ELE CRIA:
--   Bucket público "enfeites" (fotos/vídeos das bolinhas, máx. 15 MB)
--   Tabela public.bolinhas   (40 slots, id 1..40)
--   Tabela public.presentes  (12 caixas, id 1..12)
--   RLS + 5 funções RPC com validação de senha no servidor
--   Realtime habilitado nas duas tabelas
--
-- SEGURANÇA: a senha e a mensagem do amigo secreto NUNCA podem ser lidas
-- por SELECT direto. Só as RPCs SECURITY DEFINER leem senha_hash/mensagem.
-- Por isso, abaixo, o acesso SELECT do anon é limitado por coluna.
-- NUNCA use a chave service_role no site: ela ignora o RLS.
-- ============================================================================

-- 1. Extensão de criptografia (hash de senha com bcrypt)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- As funcoes abaixo usam search_path = public, extensions, para que
-- gen_salt()/crypt() do pgcrypto sejam encontradas mesmo quando a
-- extensao esta instalada no schema "extensions" (padrao do Supabase).

-- 2. Bucket público para fotos e vídeos das bolinhas (limite 15 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'enfeites',
  'enfeites',
  true,
  15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
)
ON CONFLICT (id) DO NOTHING;

-- Políticas de Storage (idempotentes: dá para rodar o script de novo)
DROP POLICY IF EXISTS "Leitura publica enfeites" ON storage.objects;
CREATE POLICY "Leitura publica enfeites" ON storage.objects
  FOR SELECT USING (bucket_id = 'enfeites');

DROP POLICY IF EXISTS "Upload publico enfeites" ON storage.objects;
CREATE POLICY "Upload publico enfeites" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'enfeites');

DROP POLICY IF EXISTS "Exclusao via RPC/Service" ON storage.objects;
CREATE POLICY "Exclusao via RPC/Service" ON storage.objects
  FOR DELETE USING (bucket_id = 'enfeites');

-- 3. Tabela das 40 Bolinhas
CREATE TABLE IF NOT EXISTS public.bolinhas (
  id INT PRIMARY KEY CHECK (id >= 1 AND id <= 40),
  autor TEXT,
  media_url TEXT,
  media_type TEXT CHECK (media_type IN ('image', 'video')),
  storage_path TEXT,
  senha_hash TEXT,
  ocupada BOOLEAN DEFAULT FALSE,
  atualizado_em TIMESTAMPTZ DEFAULT NOW()
);

-- Popular os 40 slots vazios
INSERT INTO public.bolinhas (id)
SELECT generate_series(1, 40)
ON CONFLICT (id) DO NOTHING;

-- 4. Tabela das Caixas de Presente (Amigo Secreto)
CREATE TABLE IF NOT EXISTS public.presentes (
  id INT PRIMARY KEY CHECK (id >= 1 AND id <= 12),
  remetente TEXT,
  destinatario TEXT,
  mensagem TEXT,
  senha_hash TEXT,
  ocupada BOOLEAN DEFAULT FALSE,
  atualizado_em TIMESTAMPTZ DEFAULT NOW()
);

-- Popular as 12 caixas de presente na base da árvore
INSERT INTO public.presentes (id)
SELECT generate_series(1, 12)
ON CONFLICT (id) DO NOTHING;

-- 5. RLS (Row Level Security)
ALTER TABLE public.bolinhas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presentes ENABLE ROW LEVEL SECURITY;

-- Leitura pública de status (idempotente)
DROP POLICY IF EXISTS "Leitura publica status bolinhas" ON public.bolinhas;
CREATE POLICY "Leitura publica status bolinhas" ON public.bolinhas
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "Leitura publica status presentes" ON public.presentes;
CREATE POLICY "Leitura publica status presentes" ON public.presentes
  FOR SELECT USING (true);

-- Bloquear UPDATE/DELETE direto pelo cliente (forçando uso das RPCs
-- validadas por senha). Nenhuma política de UPDATE/DELETE direta é
-- criada para anon.

-- 6. TRAVA DE COLUNAS SENSÍVEIS (correção importante)
-- Sem isto, qualquer pessoa com a chave anon podia fazer
-- SELECT * e ler a mensagem do amigo secreto e o hash da senha.
-- A partir daqui o anon só lê as colunas seguras; senha_hash e
-- mensagem só são lidas dentro das RPCs SECURITY DEFINER abaixo.
REVOKE ALL ON public.bolinhas FROM anon, authenticated;
GRANT SELECT (id, autor, media_url, media_type, ocupada, atualizado_em)
  ON public.bolinhas TO anon, authenticated;

REVOKE ALL ON public.presentes FROM anon, authenticated;
GRANT SELECT (id, remetente, destinatario, ocupada, atualizado_em)
  ON public.presentes TO anon, authenticated;

-- 7. Realtime: sem isto, o postgres_changes do script.js não recebe
-- as mudanças de outros usuários (a árvore não atualizaria sozinha).
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.bolinhas;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.presentes;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- =========================================================================
-- FUNÇÕES RPC SEGURAS (VALIDAÇÃO DE SENHA NO SERVIDOR)
-- SET search_path = public evita que uma função SECURITY DEFINER seja
-- desviada por objetos criados em outro schema.
-- =========================================================================

-- RPC 1: Salvar ou atualizar bolinha
CREATE OR REPLACE FUNCTION public.salvar_bolinha(
  p_id INT,
  p_autor TEXT,
  p_media_url TEXT,
  p_media_type TEXT,
  p_storage_path TEXT,
  p_senha TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ocupada BOOLEAN;
  v_hash TEXT;
BEGIN
  SELECT ocupada, senha_hash INTO v_ocupada, v_hash FROM public.bolinhas WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Bolinha inválida.');
  END IF;

  IF v_ocupada THEN
    IF v_hash IS NULL OR crypt(p_senha, v_hash) <> v_hash THEN
      RETURN jsonb_build_object('ok', false, 'erro', 'Senha incorreta para editar esta bolinha.');
    END IF;
  END IF;

  UPDATE public.bolinhas
  SET autor = p_autor,
      media_url = p_media_url,
      media_type = p_media_type,
      storage_path = p_storage_path,
      senha_hash = CASE WHEN NOT v_ocupada THEN crypt(p_senha, gen_salt('bf')) ELSE v_hash END,
      ocupada = TRUE,
      atualizado_em = NOW()
  WHERE id = p_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- RPC 2: Excluir conteúdo da bolinha
CREATE OR REPLACE FUNCTION public.excluir_bolinha(
  p_id INT,
  p_senha TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
  v_path TEXT;
BEGIN
  SELECT senha_hash, storage_path INTO v_hash, v_path FROM public.bolinhas WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Bolinha inválida.');
  END IF;

  IF v_hash IS NULL OR crypt(p_senha, v_hash) <> v_hash THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Senha incorreta. Exclusão negada.');
  END IF;

  UPDATE public.bolinhas
  SET autor = NULL,
      media_url = NULL,
      media_type = NULL,
      storage_path = NULL,
      senha_hash = NULL,
      ocupada = FALSE,
      atualizado_em = NOW()
  WHERE id = p_id;

  RETURN jsonb_build_object('ok', true, 'storage_path', v_path);
END;
$$;

-- RPC 3: Salvar presente de Amigo Secreto
CREATE OR REPLACE FUNCTION public.salvar_presente(
  p_id INT,
  p_remetente TEXT,
  p_destinatario TEXT,
  p_mensagem TEXT,
  p_senha TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ocupada BOOLEAN;
  v_hash TEXT;
BEGIN
  SELECT ocupada, senha_hash INTO v_ocupada, v_hash FROM public.presentes WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Caixa inválida.');
  END IF;

  IF v_ocupada THEN
    IF v_hash IS NULL OR crypt(p_senha, v_hash) <> v_hash THEN
      RETURN jsonb_build_object('ok', false, 'erro', 'Esta caixa já possui mensagem protegida. Senha inválida.');
    END IF;
  END IF;

  UPDATE public.presentes
  SET remetente = p_remetente,
      destinatario = p_destinatario,
      mensagem = p_mensagem,
      senha_hash = CASE WHEN NOT v_ocupada THEN crypt(p_senha, gen_salt('bf')) ELSE v_hash END,
      ocupada = TRUE,
      atualizado_em = NOW()
  WHERE id = p_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- RPC 4: Ler presente de Amigo Secreto (exige senha no servidor)
CREATE OR REPLACE FUNCTION public.ler_presente(
  p_id INT,
  p_senha TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_reg public.presentes%ROWTYPE;
BEGIN
  SELECT * INTO v_reg FROM public.presentes WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Caixa inválida.');
  END IF;

  IF NOT v_reg.ocupada THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Esta caixa ainda está vazia.');
  END IF;

  IF v_reg.senha_hash IS NULL OR crypt(p_senha, v_reg.senha_hash) <> v_reg.senha_hash THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Senha incorreta. Acesso negado.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'remetente', v_reg.remetente,
    'destinatario', v_reg.destinatario,
    'mensagem', v_reg.mensagem
  );
END;
$$;

-- RPC 5: Excluir presente de Amigo Secreto
CREATE OR REPLACE FUNCTION public.excluir_presente(
  p_id INT,
  p_senha TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT senha_hash INTO v_hash FROM public.presentes WHERE id = p_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Caixa inválida.');
  END IF;

  IF v_hash IS NULL OR crypt(p_senha, v_hash) <> v_hash THEN
    RETURN jsonb_build_object('ok', false, 'erro', 'Senha incorreta. Não é possível apagar.');
  END IF;

  UPDATE public.presentes
  SET remetente = NULL,
      destinatario = NULL,
      mensagem = NULL,
      senha_hash = NULL,
      ocupada = FALSE,
      atualizado_em = NOW()
  WHERE id = p_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Permissão explícita de execução das RPCs pelo site (chave anon)
GRANT EXECUTE ON FUNCTION public.salvar_bolinha(INT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_bolinha(INT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_presente(INT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ler_presente(INT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_presente(INT, TEXT) TO anon, authenticated;

-- ============================================================================
-- CONFERÊNCIA RÁPIDA (rode no SQL Editor depois do script):
--   SELECT count(*) FROM public.bolinhas;    -- deve dar 40
--   SELECT count(*) FROM public.presentes;   -- deve dar 12
--   SELECT id, name, public FROM storage.buckets WHERE id = 'enfeites';
-- ============================================================================
