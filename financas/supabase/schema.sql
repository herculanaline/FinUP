-- =========================================================
-- Gestão Financeira (Pessoal / MEI / Integrado) - Supabase
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- =========================================================

create extension if not exists "pgcrypto";

-- ---------- Perfil ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  mode text not null default 'pessoal' check (mode in ('pessoal','mei','ambos')),
  cnpj text,
  mei_annual_limit numeric(14,2) not null default 81000,
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- Contas ----------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  bank text,
  scope text not null check (scope in ('pessoal','mei')),
  initial_balance numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- Categorias ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('entrada','saida')),
  scope text not null check (scope in ('pessoal','mei')),
  keywords text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------- Transações ----------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  scope text not null check (scope in ('pessoal','mei')),
  date date not null,
  description text not null,
  amount numeric(14,2) not null,           -- positivo = entrada, negativo = saída
  external_id text,                         -- FITID do OFX ou hash do CSV (evita duplicar)
  is_transfer boolean not null default false, -- ex.: pró-labore MEI -> pessoal
  created_at timestamptz not null default now(),
  unique (account_id, external_id)
);
create index if not exists transactions_user_date on public.transactions(user_id, date);

-- ---------- Metas / planos ----------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  scope text not null check (scope in ('pessoal','mei')),
  target_amount numeric(14,2) not null check (target_amount > 0),
  saved_amount numeric(14,2) not null default 0,
  target_date date not null,
  created_at timestamptz not null default now()
);

-- ---------- Segurança: RLS (cada usuário só vê os próprios dados) ----------
alter table public.profiles     enable row level security;
alter table public.accounts     enable row level security;
alter table public.categories   enable row level security;
alter table public.transactions enable row level security;
alter table public.goals        enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own accounts" on public.accounts;
create policy "own accounts" on public.accounts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own categories" on public.categories;
create policy "own categories" on public.categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.accounts a where a.id = account_id and a.user_id = auth.uid())
  );

drop policy if exists "own goals" on public.goals;
create policy "own goals" on public.goals
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Novo usuário: cria perfil + categorias padrão ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));

  insert into public.categories (user_id, name, kind, scope, keywords) values
    -- Pessoal
    (new.id, 'Salário',        'entrada', 'pessoal', array['salario','salário','folha','pagto sal']),
    (new.id, 'Pró-labore MEI', 'entrada', 'pessoal', array['pro labore','pró-labore','prolabore']),
    (new.id, 'Outras entradas','entrada', 'pessoal', array['pix recebido','ted recebida','doc recebido']),
    (new.id, 'Moradia',        'saida',   'pessoal', array['aluguel','condominio','condomínio','energia','enel','coelce','agua','água','cagece','internet']),
    (new.id, 'Alimentação',    'saida',   'pessoal', array['ifood','mercado','supermercado','padaria','restaurante','atacadao','atacadão','assai','assaí']),
    (new.id, 'Transporte',     'saida',   'pessoal', array['uber','99app','99 pop','combustivel','combustível','posto','ipiranga','shell']),
    (new.id, 'Saúde',          'saida',   'pessoal', array['farmacia','farmácia','drogaria','pague menos','unimed','hapvida','clinica','clínica']),
    (new.id, 'Lazer',          'saida',   'pessoal', array['netflix','spotify','cinema','steam','prime video','disney']),
    (new.id, 'Educação',       'saida',   'pessoal', array['escola','faculdade','curso','udemy','alura']),
    (new.id, 'Dívidas/Cartão', 'saida',   'pessoal', array['fatura','cartao','cartão','emprestimo','empréstimo','financiamento']),
    (new.id, 'Investimentos',  'saida',   'pessoal', array['aplicacao','aplicação','tesouro','cdb','corretora']),
    (new.id, 'Outras saídas',  'saida',   'pessoal', array[]::text[]),
    -- MEI
    (new.id, 'Vendas/Serviços','entrada', 'mei', array['pix recebido','venda','nf','recebimento','maquininha','stone','cielo','pagseguro','mercado pago']),
    (new.id, 'Outras receitas','entrada', 'mei', array[]::text[]),
    (new.id, 'DAS MEI',        'saida',   'mei', array['das','simples nacional','pgmei']),
    (new.id, 'Fornecedores',   'saida',   'mei', array['fornecedor','material','estoque']),
    (new.id, 'Ferramentas/Software','saida','mei', array['google','microsoft','adobe','hostinger','aws','canva','lovable','supabase']),
    (new.id, 'Taxas bancárias','saida',   'mei', array['tarifa','taxa','iof']),
    (new.id, 'Retirada (pró-labore)','saida','mei', array['pro labore','pró-labore','prolabore','retirada']),
    (new.id, 'Outras despesas','saida',   'mei', array[]::text[]);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
