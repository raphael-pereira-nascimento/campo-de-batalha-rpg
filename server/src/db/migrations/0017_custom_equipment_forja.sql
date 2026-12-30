-- 0017: campos aditivos para criação de armas, armaduras e equipamentos no
-- Registro do Mundo, integrados à Forja existente.
-- Os valores de melhoria por material são provisórios e configuráveis;
-- nenhuma regra aprovada de fabricação ou combate é alterada.
ALTER TABLE custom_equipment
  ADD COLUMN IF NOT EXISTS subcategoria TEXT,
  ADD COLUMN IF NOT EXISTS raridade TEXT NOT NULL DEFAULT 'comum',
  ADD COLUMN IF NOT EXISTS peso NUMERIC(10,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS slots INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS preco_base INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS descricao TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS melhorias_por_material JSONB NOT NULL DEFAULT '{}'::jsonb;
