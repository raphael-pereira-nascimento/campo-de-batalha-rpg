-- 0016: campos aditivos para criação de inimigos e chefes no Registro do Mundo.
-- Reaproveita custom_monsters e as regras já aprovadas de golpes, efeitos e Eclipse.
-- Nenhuma regra de combate é alterada: especial/ultimate são descritivos (sem barras).
ALTER TABLE custom_monsters
  ADD COLUMN IF NOT EXISTS habilidades JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS efeitos JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS especial TEXT,
  ADD COLUMN IF NOT EXISTS ultimate TEXT,
  ADD COLUMN IF NOT EXISTS is_eclipse BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS variante_eclipse TEXT,
  ADD COLUMN IF NOT EXISTS variante_eclipse_spell TEXT;
