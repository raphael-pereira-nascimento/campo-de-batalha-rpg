-- Estado aditivo da Vivianita por personagem (Retorno dos Mortos / recarga).
-- DEFAULT '{}' preserva as fichas existentes sem reescrita.
ALTER TABLE characters ADD COLUMN IF NOT EXISTS vivianita JSONB NOT NULL DEFAULT '{}'::jsonb;
