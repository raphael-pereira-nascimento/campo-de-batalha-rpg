-- 0018: receitas de comidas, bebidas e poções mágicas criadas no Registro do Mundo.
-- Integradas à Taverna ("Criar & Preparar"), reaproveitando o esquema de efeitos
-- já usado pelo combate. Custos e efeitos são PROVISÓRIOS e configuráveis;
-- nenhuma regra aprovada da Taverna ou do combate é alterada.
CREATE TABLE IF NOT EXISTS custom_consumables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,                    -- comida | bebida | pocao
  emoji TEXT NOT NULL DEFAULT '🧪',
  descricao TEXT NOT NULL DEFAULT '',
  custo INTEGER NOT NULL DEFAULT 0,      -- bronze (centavos), provisório/configurável
  efeitos JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_custom_consumables_creator ON custom_consumables(creator_id);
