-- NeuralForge Developer API keys
-- API keys are managed exclusively by the FastAPI backend. Do not grant browser roles access.
create table if not exists public.neuralforge_api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  key_prefix text not null,
  key_hash text not null unique,
  constraint neuralforge_api_keys_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists neuralforge_api_keys_user_created_idx
  on public.neuralforge_api_keys(user_id, created_at desc);
alter table public.neuralforge_api_keys enable row level security;
revoke all on public.neuralforge_api_keys from anon, authenticated;
