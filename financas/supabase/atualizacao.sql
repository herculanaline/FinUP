-- =========================================================
-- Atualização do FinUp (investimentos, metas detalhadas, cofrinhos no extrato)
-- Pode rodar mais de uma vez sem problema.
-- =========================================================

-- Taxas de referência usadas nas estimativas (o usuário ajusta em Configurações)
alter table public.profiles add column if not exists cdi_rate  numeric(6,2) not null default 14.90;
alter table public.profiles add column if not exists ipca_rate numeric(6,2) not null default 4.50;

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('pessoal','mei')),
  name text not null,
  institution text,
  type text not null,
  rate_kind text not null check (rate_kind in ('cdi_pct','pre','ipca_plus','poupanca','variavel')),
  rate_value numeric(8,4) not null default 0,
  liquidity text not null default 'diaria' check (liquidity in ('diaria','vencimento')),
  maturity_date date,
  created_at timestamptz not null default now()
);

create table if not exists public.investment_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  investment_id uuid not null references public.investments(id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('aporte','resgate','rendimento')),
  amount numeric(14,2) not null,   -- aporte/resgate: valor positivo; rendimento: pode ser negativo
  note text,
  created_at timestamptz not null default now()
);
create index if not exists inv_mov_user_date on public.investment_movements(user_id, date);

alter table public.investments enable row level security;
alter table public.investment_movements enable row level security;

drop policy if exists "own investments" on public.investments;
create policy "own investments" on public.investments
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own investment movements" on public.investment_movements;
create policy "own investment movements" on public.investment_movements
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.investments i where i.id = investment_id and i.user_id = auth.uid())
  );


-- ---------- Metas detalhadas e vínculo extrato ↔ aplicação ----------
alter table public.goals add column if not exists category text not null default 'outro';
alter table public.goals add column if not exists investment_id uuid references public.investments(id) on delete set null;
alter table public.goals add column if not exists monthly_plan numeric(14,2);
alter table public.investment_movements add column if not exists transaction_id uuid references public.transactions(id) on delete set null;
create unique index if not exists inv_mov_transaction on public.investment_movements(transaction_id) where transaction_id is not null;

-- ---------- Saldo das contas com data de referência ----------
-- O saldo informado vale no fim desta data; só lançamentos depois dela alteram o saldo.
alter table public.accounts add column if not exists balance_date date;

-- ---------- Cartões de crédito, dívidas e score ----------
alter table public.profiles add column if not exists credit_score integer;
alter table public.profiles add column if not exists credit_score_date date;

create table if not exists public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('pessoal','mei')),
  name text not null,
  bank text,
  credit_limit numeric(14,2) not null default 0,
  closing_day smallint check (closing_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  open_amount numeric(14,2) not null default 0,     -- fatura aberta (ainda não fechou)
  closed_amount numeric(14,2) not null default 0,   -- fatura fechada a pagar
  future_installments numeric(14,2) not null default 0, -- compras parceladas que vão cair nas próximas faturas
  created_at timestamptz not null default now()
);

create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('pessoal','mei')),
  name text not null,
  creditor text,
  type text not null default 'emprestimo',
  original_amount numeric(14,2) not null default 0,
  balance numeric(14,2) not null default 0,          -- saldo devedor atual
  installment numeric(14,2) not null default 0,      -- valor da parcela
  installments_total integer not null default 0,
  installments_paid integer not null default 0,
  monthly_rate numeric(7,3) not null default 0,      -- juros ao mês (%)
  due_day smallint check (due_day between 1 and 31),
  negative boolean not null default false,           -- negativada (Serasa/SPC)
  notes text,
  created_at timestamptz not null default now()
);

alter table public.credit_cards add column if not exists secured_limit numeric(14,2) not null default 0;
alter table public.credit_cards add column if not exists secured_investment_id uuid references public.investments(id) on delete set null;
alter table public.credit_cards enable row level security;
alter table public.debts enable row level security;
drop policy if exists "own cards" on public.credit_cards;
create policy "own cards" on public.credit_cards for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own debts" on public.debts;
create policy "own debts" on public.debts for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Gastos fixos x variáveis e contas de benefício (VA/VR) ----------
-- nature: 'fixo' | 'variavel'; vazio = o app decide pelo nome da categoria
alter table public.categories add column if not exists nature text check (nature in ('fixo','variavel'));
alter table public.profiles add column if not exists budget jsonb;  -- ajustes manuais do orçamento/projeção
alter table public.accounts add column if not exists kind text not null default 'conta';
alter table public.accounts add column if not exists monthly_credit numeric(14,2) not null default 0;
alter table public.accounts add column if not exists credit_day smallint;

-- ---------- Regras de categoria aprendidas com as correções do usuário ----------
create table if not exists public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pattern text not null,              -- estabelecimento/pessoa, em minúsculas
  kind text not null check (kind in ('entrada','saida')),
  scope text not null check (scope in ('pessoal','mei')),
  category_id uuid not null references public.categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, pattern, kind, scope)
);
alter table public.category_rules enable row level security;
drop policy if exists "own rules" on public.category_rules;
create policy "own rules" on public.category_rules for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Categorias novas/atualizadas para quem já tem conta
update public.categories
   set keywords = array(select distinct unnest(keywords || array['cofrinho','caixinha','porquinho','rdb','guardado','dinheiro guardado','guardar']))
 where name in ('Investimentos','Aplicação financeira');

insert into public.categories (user_id, name, kind, scope, keywords)
select p.id, v.name, v.kind, v.scope, v.keywords
from public.profiles p
cross join (values
  ('Resgate de investimento','entrada','pessoal', array['resgate','resgatado','dinheiro resgatado','resg ']),
  ('Resgate de investimento','entrada','mei',     array['resgate','resgatado','dinheiro resgatado','resg ']),
  ('Aplicação financeira',   'saida',  'mei',     array['aplicacao','aplicação','cdb','cofrinho','caixinha','rdb','tesouro','dinheiro guardado','guardado']),
  ('Transferência entre contas','entrada','pessoal', array['mesma titularidade']),
  ('Transferência entre contas','saida',  'pessoal', array['mesma titularidade']),
  ('Transferência entre contas','entrada','mei',     array['mesma titularidade']),
  ('Transferência entre contas','saida',  'mei',     array['mesma titularidade'])
) as v(name, kind, scope, keywords)
where not exists (
  select 1 from public.categories c where c.user_id = p.id and c.name = v.name and c.scope = v.scope and c.kind = v.kind
);

update public.categories
   set keywords = array(select distinct unnest(keywords || array['resgatado','dinheiro resgatado']))
 where name = 'Resgate de investimento';

-- Categorias padrão para novos usuários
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
    (new.id, 'Lazer',          'saida',   'pessoal', array['cinema','steam','show','ingresso','teatro']),
    (new.id, 'Streaming',      'saida',   'pessoal', array['netflix','spotify','prime video','primevideo','amazon prime','disney','hbo','max.com','globoplay','deezer','youtube premium','google youtube','apple.com/bill','paramount','crunchyroll','star+','telecine']),
    (new.id, 'Presentes',      'saida',   'pessoal', array['presente']),
    (new.id, 'Pensão',         'saida',   'pessoal', array['pensao','pensão','pensao alimenticia','pensão alimentícia']),
    (new.id, 'Doações',        'entrada', 'pessoal', array['doacao','doação','doacoes','doações']),
    (new.id, 'Presentes',      'entrada', 'pessoal', array['presente']),
    (new.id, 'Pensão',         'entrada', 'pessoal', array['pensao','pensão','pensao alimenticia','pensão alimentícia']),
    (new.id, 'Educação',       'saida',   'pessoal', array['escola','faculdade','curso','udemy','alura']),
    (new.id, 'Dívidas/Cartão', 'saida',   'pessoal', array['fatura','cartao','cartão','emprestimo','empréstimo','financiamento']),
    (new.id, 'Investimentos',  'saida',   'pessoal', array['aplicacao','aplicação','tesouro','cdb','corretora','cofrinho','caixinha','porquinho','rdb','guardado','dinheiro guardado','guardar']),
    (new.id, 'Resgate de investimento','entrada','pessoal', array['resgate','resgatado','dinheiro resgatado','resg ']),
    (new.id, 'Outras saídas',  'saida',   'pessoal', array[]::text[]),
    (new.id, 'Transferência entre contas','entrada','pessoal', array['mesma titularidade']),
    (new.id, 'Transferência entre contas','saida','pessoal', array['mesma titularidade']),
    (new.id, 'Transferência entre contas','entrada','mei', array['mesma titularidade']),
    (new.id, 'Transferência entre contas','saida','mei', array['mesma titularidade']),
    -- MEI
    (new.id, 'Vendas/Serviços','entrada', 'mei', array['pix recebido','venda','nf','recebimento','maquininha','stone','cielo','pagseguro','mercado pago']),
    (new.id, 'Outras receitas','entrada', 'mei', array[]::text[]),
    (new.id, 'Resgate de investimento','entrada','mei', array['resgate','resgatado','dinheiro resgatado','resg ']),
    (new.id, 'Aplicação financeira','saida','mei', array['aplicacao','aplicação','cdb','cofrinho','caixinha','rdb','tesouro']),
    (new.id, 'DAS MEI',        'saida',   'mei', array['das','simples nacional','pgmei']),
    (new.id, 'Fornecedores',   'saida',   'mei', array['fornecedor','material','estoque']),
    (new.id, 'Ferramentas/Software','saida','mei', array['google','microsoft','adobe','hostinger','aws','canva','lovable','supabase']),
    (new.id, 'Taxas bancárias','saida',   'mei', array['tarifa','taxa','iof']),
    (new.id, 'Retirada (pró-labore)','saida','mei', array['pro labore','pró-labore','prolabore','retirada']),
    (new.id, 'Outras despesas','saida',   'mei', array[]::text[]);

  perform public.mirror_categories(new.id);

  return new;
end;
$$;


-- ---------- Mesmas categorias em Pessoal e MEI ----------
-- Copia para o outro escopo cada categoria que só existe em um deles.
create or replace function public.mirror_categories(uid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.categories (user_id, name, kind, scope, keywords, nature)
  select c.user_id, c.name, c.kind,
         case c.scope when 'pessoal' then 'mei' else 'pessoal' end,
         case when c.kind = 'saida' then c.keywords else '{}'::text[] end,
         c.nature
  from public.categories c
  where c.user_id = uid
    and c.name not in ('Pró-labore MEI', 'Retirada (pró-labore)')
    and not exists (
      select 1 from public.categories o
      where o.user_id = c.user_id and o.name = c.name and o.kind = c.kind
        and o.scope = case c.scope when 'pessoal' then 'mei' else 'pessoal' end
    );
$$;

-- Streaming, presentes, pensão e doações
update public.categories
   set keywords = array(select k from unnest(keywords) k where k not in ('netflix','spotify','prime video','disney'))
 where name = 'Lazer';

insert into public.categories (user_id, name, kind, scope, keywords)
select p.id, v.name, v.kind, 'pessoal', v.keywords
from public.profiles p
cross join (values
  ('Streaming','saida', array['netflix','spotify','prime video','primevideo','amazon prime','disney','hbo','max.com','globoplay','deezer','youtube premium','google youtube','apple.com/bill','paramount','crunchyroll','star+','telecine']),
  ('Presentes','saida', array['presente']),
  ('Pensão','saida', array['pensao','pensão','pensao alimenticia','pensão alimentícia']),
  ('Doações','entrada', array['doacao','doação','doacoes','doações']),
  ('Presentes','entrada', array['presente']),
  ('Pensão','entrada', array['pensao','pensão','pensao alimenticia','pensão alimentícia'])
) as v(name, kind, keywords)
where not exists (
  select 1 from public.categories c where c.user_id = p.id and c.name = v.name and c.kind = v.kind and c.scope = 'pessoal'
);

select public.mirror_categories(id) from public.profiles;


